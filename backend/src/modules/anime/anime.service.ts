import {
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { WINSTON_MODULE_PROVIDER } from 'nest-winston';
import { Logger } from 'winston';
import { CacheService } from '../../common/cache/cache.service';
import { getWithStaleFallback } from '../../common/cache/stale-cache';
import { AnilistClient } from '../../common/http/anilist/anilist.client';
import { AnimeThemesClient } from '../../common/http/animethemes/animethemes.client';
import { TenraiClient } from '../../common/http/tenrai/tenrai.client';
import { TmdbClient } from '../../common/http/tmdb/tmdb.client';
import { describeError } from '../../common/http/upstream-errors';
import {
  AnimeSeason,
  AnimeSort,
  QuickFilter,
  SearchAnimeDto,
} from './dto/search-anime.dto';
import {
  AnilistDetailData,
  AnilistMediaDetail,
  AnilistSearchData,
} from './interfaces/anilist-response.interface';
import {
  AnimeCharacter,
  AnimeDetailBlock,
  AnimeDetailResponse,
  AnimeNewsItem,
  AnimePicture,
  AnimePromoVideo,
  AnimeRecommendation,
  AnimeRelation,
  AnimeReview,
  AnimeSearchResponse,
  AnimeThemeItem,
  SourceResult,
} from './interfaces/anime-response.interface';
import {
  AnimeThemesAnime,
  AnimeThemesByExternalSiteResponse,
  AnimeThemesBySlugResponse,
  AnimeThemesSearchResponse,
  AnimeThemesTheme,
  AnimeThemesVideo,
  TenraiNewsResponse,
  TenraiPicturesResponse,
  TenraiReviewsResponse,
  TenraiVideosResponse,
  TmdbImagesResponse,
  TmdbMovieSearchResponse,
  TmdbMovieSearchResult,
  TmdbSearchResponse,
  TmdbSearchResult,
  TmdbTvDetail,
} from './interfaces/external-apis.interface';
import {
  ANIME_DETAIL_QUERY,
  SEARCH_ANIME_QUERY,
} from './queries/anime.queries';

// Resultado interno de fetchTenraiData
interface TenraiBundle {
  news: TenraiNewsResponse | null;
  pictures: TenraiPicturesResponse | null;
  reviews: TenraiReviewsResponse | null;
  videos: TenraiVideosResponse | null;
}

// Resultado interno de fetchTmdbData
interface TmdbBundle {
  images: TmdbImagesResponse | null;
  detail: TmdbTvDetail | null;
}

// ── TTL de caché (segundos) ──────────────────────────────────────
const MEDIA_TTL = 3600; // AniList (detalle): fresco 1 h
const MEDIA_STALE_TTL = 24 * 3600; // y copia antigua hasta 24 h
const LIST_TTL = 600; // listas de búsqueda: fresco 10 min
const LIST_STALE_TTL = 6 * 3600; // y copia antigua hasta 6 h
const TENRAI_TTL = 3600;
const THEMES_TTL = 24 * 3600;
const THEMES_EMPTY_TTL = 3600; // AnimeThemes sin temas: reintentar antes, por si los añaden
const TMDB_TTL = 6 * 3600;
const FAILED_TTL = 30; // una fuente que falló se vuelve a intentar a los 30 s

// Tope de tiempo para cada fuente opcional (los clientes ya tienen 8 s por petición)
const SOURCE_TIMEOUT_MS = 10_000;

@Injectable()
export class AnimeService {
  private readonly TMDB_POSTER_BASE = 'https://image.tmdb.org/t/p/w342';
  private readonly TMDB_BACKDROP_BASE = 'https://image.tmdb.org/t/p/w780';

  // Detalles en curso: evita repetir las mismas llamadas si llegan peticiones simultáneas
  private readonly inflightDetails = new Map<
    number,
    Promise<AnimeDetailResponse>
  >();

  constructor(
    private readonly anilist: AnilistClient,
    private readonly tenrai: TenraiClient,
    private readonly tmdb: TmdbClient,
    private readonly animeThemes: AnimeThemesClient,
    private readonly cache: CacheService,
    @Inject(WINSTON_MODULE_PROVIDER) private readonly logger: Logger,
  ) {}

  // ── Search ────────────────────────────────────────────────────────

  async searchAnime(dto: SearchAnimeDto): Promise<AnimeSearchResponse> {
    const variables = this.resolveSearchVariables(dto);
    const cacheKey = this.buildCacheKey('anime:search', variables);

    return getWithStaleFallback<AnimeSearchResponse>(this.cache, this.logger, {
      key: cacheKey,
      label: 'AniList lista de animes',
      freshTtl: LIST_TTL,
      staleTtl: LIST_STALE_TTL,
      fetch: async () => {
        this.logger.info('Fetching anime list from AniList', { variables });

        const data = await this.anilist.query<AnilistSearchData>(
          SEARCH_ANIME_QUERY,
          { ...variables, isAdult: false },
        );

        return {
          data: data.Page.media.map((m) => ({
            id: m.id,
            title: { romaji: m.title.romaji, english: m.title.english ?? null },
            coverImage: {
              large: m.coverImage.large,
              extraLarge: m.coverImage.extraLarge,
              color: m.coverImage.color ?? null,
            },
            format: m.format ?? null,
            status: m.status ?? null,
            episodes: m.episodes ?? null,
            season: m.season ?? null,
            seasonYear: m.seasonYear ?? null,
            averageScore: m.averageScore ?? null,
          })),
          pageInfo: data.Page.pageInfo,
        };
      },
    });
  }

  // ── Detail ────────────────────────────────────────────────────────

  async getAnimeDetail(id: number): Promise<AnimeDetailResponse> {
    // Si ya hay una carga del mismo anime en curso, nos colgamos de ella
    const pending = this.inflightDetails.get(id);
    if (pending) {
      this.logger.debug('Detalle en curso, reutilizo la petición', { id });
      return pending;
    }

    const promise = this.loadAnimeDetail(id).finally(() => {
      this.inflightDetails.delete(id);
    });
    this.inflightDetails.set(id, promise);
    return promise;
  }

  private async loadAnimeDetail(id: number): Promise<AnimeDetailResponse> {
    // 1. AniList — obligatorio: si falla, la excepción llega tal cual al controlador
    const media = await this.getAnilistMedia(id);
    const { idMal, title, seasonYear } = media;

    // Títulos de precuelas/padre para el fallback de TMDB
    const prequelTitles = media.relations.edges
      .filter(
        (e) =>
          (e.relationType === 'PREQUEL' || e.relationType === 'PARENT') &&
          !e.node.isAdult,
      )
      .map((e) => ({
        romaji: e.node.title.romaji,
        english: e.node.title.english ?? null,
      }));

    // Si AniList trae un tráiler utilizable, no pedimos los vídeos a Tenrai
    const anilistTrailer = this.sanitizeTrailer(media.trailer);

    // 2. Fuentes opcionales en paralelo. Ninguna lanza: devuelven { data, failed }.
    const [tenraiSrc, themesSrc, tmdbSrc] = await Promise.all([
      idMal
        ? this.getTenraiSource(id, idMal, !anilistTrailer)
        : Promise.resolve<SourceResult<TenraiBundle>>({
            data: null,
            failed: [],
          }),
      this.getThemesSource(id, idMal, title.romaji),
      this.getTmdbSource(id, () =>
        this.fetchTmdbData(
          title.english ?? null,
          title.romaji,
          seasonYear ?? null,
          media.countryOfOrigin ?? null,
          media.format ?? null,
          prequelTitles,
        ),
      ),
    ]);

    const unavailable = [
      ...new Set<AnimeDetailBlock>([
        ...tenraiSrc.failed,
        ...themesSrc.failed,
        ...tmdbSrc.failed,
      ]),
    ];

    if (unavailable.length > 0) {
      this.logger.info('Detalle servido con bloques no disponibles', {
        id,
        unavailable,
      });
    }

    return this.buildDetailResponse(
      media,
      tenraiSrc.data,
      themesSrc.data,
      tmdbSrc.data,
      anilistTrailer,
      unavailable,
    );
  }

  // ── Fuente obligatoria: AniList ───────────────────────────────────

  private getAnilistMedia(id: number): Promise<AnilistDetailData['Media']> {
    return getWithStaleFallback<AnilistDetailData['Media']>(
      this.cache,
      this.logger,
      {
        key: `anime:media:${id}`,
        label: 'AniList media',
        freshTtl: MEDIA_TTL,
        staleTtl: MEDIA_STALE_TTL,
        fetch: async () => {
          this.logger.info('Fetching anime from AniList', { id });
          try {
            const data = await this.anilist.query<AnilistDetailData>(
              ANIME_DETAIL_QUERY,
              {
                id,
                isAdult: false,
              },
            );
            return data.Media;
          } catch (err) {
            // Solo un 404 real significa "no existe"
            if (err instanceof NotFoundException) {
              throw new NotFoundException(`Anime con ID ${id} no encontrado`);
            }
            throw err;
          }
        },
      },
    );
  }

  // ── Fuentes opcionales ────────────────────────────────────────────

  private getTenraiSource(
    id: number,
    malId: number,
    needVideos: boolean,
  ): Promise<SourceResult<TenraiBundle>> {
    return this.loadSource<TenraiBundle>({
      id,
      label: 'Tenrai',
      key: `anime:tenrai:${malId}:${needVideos ? 'v' : 'n'}`,
      okTtl: TENRAI_TTL,
      errorBlocks: [
        'news',
        'pictures',
        'reviews',
        ...(needVideos ? (['promoVideos'] as const) : []),
      ],
      load: () => this.fetchTenraiData(malId, needVideos),
    });
  }

  private getThemesSource(
    id: number,
    malId: number | null,
    romajiTitle: string,
  ): Promise<SourceResult<AnimeThemeItem[]>> {
    return this.loadSource<AnimeThemeItem[]>({
      id,
      label: 'AnimeThemes',
      key: `anime:themes:${id}`,
      okTtl: THEMES_TTL,
      errorBlocks: ['themes'],
      load: async () => {
        const themes = await this.fetchAnimeThemesData(id, malId, romajiTitle);
        return {
          data: themes,
          failed: [],
          ttl: themes.length > 0 ? THEMES_TTL : THEMES_EMPTY_TTL,
        };
      },
    });
  }

  private getTmdbSource(
    id: number,
    fetchBundle: () => Promise<TmdbBundle | null>,
  ): Promise<SourceResult<TmdbBundle>> {
    return this.loadSource<TmdbBundle>({
      id,
      label: 'TMDB',
      key: `anime:tmdb:${id}`,
      okTtl: TMDB_TTL,
      errorBlocks: ['tmdb'],
      load: async () => {
        const bundle = await fetchBundle();
        // Con coincidencia pero con imágenes o ficha sin cargar: incompleto → TTL corto
        const incomplete =
          bundle !== null && (bundle.images === null || bundle.detail === null);
        return { data: bundle, failed: incomplete ? ['tmdb'] : [] };
      },
    });
  }

  /**
   * Carga una fuente opcional con caché propia, límite de tiempo y sin lanzar nunca.
   *  - Éxito completo → se cachea `okTtl` (o el `ttl` que devuelva la propia carga).
   *  - Fallo o resultado incompleto → se cachea FAILED_TTL (30 s) para no martillear
   *    a la API, pero reintentar pronto.
   */
  private async loadSource<T>(opts: {
    id: number;
    label: string;
    key: string;
    okTtl: number;
    errorBlocks: AnimeDetailBlock[];
    load: () => Promise<SourceResult<T>>;
  }): Promise<SourceResult<T>> {
    const cached = await this.cache.get<SourceResult<T>>(opts.key);
    if (cached) {
      this.logger.debug(`Cache hit: ${opts.label}`, { id: opts.id });
      return cached;
    }

    let result: SourceResult<T>;
    try {
      result = await this.withTimeout(
        opts.load(),
        SOURCE_TIMEOUT_MS,
        opts.label,
      );
    } catch (err) {
      this.logger.warn(`${opts.label} fetch failed, continuing without it`, {
        id: opts.id,
        error: describeError(err),
      });
      result = { data: null, failed: opts.errorBlocks };
    }

    const ttl =
      result.failed.length > 0 ? FAILED_TTL : (result.ttl ?? opts.okTtl);
    await this.cache.set(opts.key, result, ttl);
    return result;
  }

  private withTimeout<T>(
    promise: Promise<T>,
    ms: number,
    label: string,
  ): Promise<T> {
    let timer: NodeJS.Timeout | undefined;

    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () =>
          reject(
            new ServiceUnavailableException(
              `${label} tardó demasiado en responder.`,
            ),
          ),
        ms,
      );
    });

    return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
  }

  // ── Private: Tenrai ───────────────────────────────────────────────

  private async fetchTenraiData(
    malId: number,
    needVideos: boolean,
  ): Promise<SourceResult<TenraiBundle>> {
    // Las llamadas salen en paralelo, pero el cliente las espacia ~300 ms
    // para respetar el límite de Tenrai.
    const [news, pictures, reviews, videos] = await Promise.allSettled([
      this.tenrai.get<TenraiNewsResponse>(`/anime/${malId}/news`),
      this.tenrai.get<TenraiPicturesResponse>(`/anime/${malId}/pictures`),
      // Por defecto Tenrai excluye las reseñas con spoilers
      this.tenrai.get<TenraiReviewsResponse>(`/anime/${malId}/reviews`),
      needVideos
        ? this.tenrai.get<TenraiVideosResponse>(`/anime/${malId}/videos`)
        : Promise.resolve(null),
    ]);

    const failed: AnimeDetailBlock[] = [];
    const errors: unknown[] = [];

    const take = <T>(
      r: PromiseSettledResult<T>,
      block: AnimeDetailBlock,
    ): T | null => {
      if (r.status === 'fulfilled') return r.value;
      failed.push(block);
      errors.push(r.reason);
      return null;
    };

    const bundle: TenraiBundle = {
      news: take(news, 'news'),
      pictures: take(pictures, 'pictures'),
      reviews: take(reviews, 'reviews'),
      videos: take(videos, 'promoVideos'),
    };

    // Una sola línea de aviso por anime, aunque fallen las cuatro llamadas
    if (failed.length > 0) {
      this.logger.warn('Tenrai: partes no disponibles', {
        malId,
        failed,
        error: describeError(errors[0]),
      });
    }

    return { data: bundle, failed };
  }

  // ── Private: AnimeThemes (GraphQL) ────────────────────────────────

  // Campos que pedimos de cada anime. Se mantiene pequeño a propósito:
  // AnimeThemes limita la complejidad de cada consulta.
  private static readonly THEMES_FIELDS = `
    slug
    themes {
      sequence slug type
      song { title { romaji } }
      entries {
        id episodes nsfw spoiler version
        videos { nodes { link basename resolution nc } }
      }
    }`;

  /**
   * Devuelve los temas del anime.
   *  - Lista vacía  → AnimeThemes no tiene ese anime o no tiene temas.
   *  - Excepción    → la consulta falló (el llamador decide qué hacer).
   */
  private async fetchAnimeThemesData(
    anilistId: number,
    malId: number | null,
    romajiTitle: string,
  ): Promise<AnimeThemeItem[]> {
    // 1) Por ID de AniList (una sola petición: slug + temas)
    let anime = await this.findThemesAnimeByExternalId('ANILIST', anilistId);

    // 2) Por ID de MAL
    if (!anime && malId) {
      this.logger.debug(
        'AnimeThemes: no hay anime por ID de AniList, pruebo con MAL',
        {
          anilistId,
          malId,
        },
      );
      anime = await this.findThemesAnimeByExternalId('MAL', malId);
    }

    // 3) Por título (solo coincidencia exacta del romaji)
    if (!anime) {
      this.logger.debug('AnimeThemes: pruebo por título', { romajiTitle });
      anime = await this.findThemesAnimeByTitle(romajiTitle);
    }

    if (!anime?.themes?.length) return [];
    return this.mapAnimeThemes(anime.themes);
  }

  private async findThemesAnimeByExternalId(
    site: 'ANILIST' | 'MAL',
    externalId: number,
  ): Promise<AnimeThemesAnime | null> {
    if (!Number.isInteger(externalId)) return null;

    const res = await this.animeThemes.query<AnimeThemesByExternalSiteResponse>(
      `{ filterAnimeByExternalSite(site: ${site}, id: [${externalId}]) {${AnimeService.THEMES_FIELDS}} }`,
    );

    // [] significa "no existe", no es un error
    return res.filterAnimeByExternalSite[0] ?? null;
  }

  private async findThemesAnimeByTitle(
    romajiTitle: string,
  ): Promise<AnimeThemesAnime | null> {
    const search = await this.animeThemes.query<AnimeThemesSearchResponse>(
      `{ search(search: ${JSON.stringify(romajiTitle)}, first: 5, page: 1) { anime { data { slug title { romaji } } } } }`,
    );

    // Solo aceptamos una coincidencia exacta: es preferible no mostrar temas
    // a mostrar los de otra temporada.
    const wanted = romajiTitle.trim().toLowerCase();
    const match = search.search.anime.data.find(
      (a) => a.title?.romaji?.trim().toLowerCase() === wanted,
    );
    if (!match) return null;

    const res = await this.animeThemes.query<AnimeThemesBySlugResponse>(
      `{ anime(slug: ${JSON.stringify(match.slug)}) {${AnimeService.THEMES_FIELDS}} }`,
    );
    return res.anime;
  }

  // ── Private: TMDB ─────────────────────────────────────────────────

  private async fetchTmdbData(
    englishTitle: string | null,
    romajiTitle: string,
    seasonYear: number | null,
    countryOfOrigin: string | null,
    format: string | null,
    prequelTitles: Array<{ romaji: string; english: string | null }>,
  ): Promise<TmdbBundle | null> {
    const isMovie = format === 'MOVIE';

    const entry = await this.findTmdbEntry(
      englishTitle,
      romajiTitle,
      seasonYear,
      countryOfOrigin,
      isMovie,
      prequelTitles,
    );
    if (!entry) return null;

    const basePath =
      entry.mediaType === 'movie' ? `/movie/${entry.id}` : `/tv/${entry.id}`;

    const [images, detail] = await Promise.allSettled([
      this.tmdb.get<TmdbImagesResponse>(`${basePath}/images`),
      this.tmdb.get<TmdbTvDetail>(basePath, { language: 'es-ES' }),
    ]);

    return {
      images: images.status === 'fulfilled' ? images.value : null,
      detail: detail.status === 'fulfilled' ? detail.value : null,
    };
  }

  private async findTmdbEntry(
    englishTitle: string | null,
    romajiTitle: string,
    year: number | null,
    countryOfOrigin: string | null,
    isMovie: boolean,
    prequelTitles: Array<{ romaji: string; english: string | null }>,
  ): Promise<{ id: number; mediaType: 'tv' | 'movie' } | null> {
    const mediaType = isMovie ? 'movie' : 'tv';
    const endpoint = isMovie ? '/search/movie' : '/search/tv';

    interface Candidate {
      title: string;
      year: number | null;
      romaji: string;
      english: string | null;
      via: 'own' | 'own-base' | 'prequel' | 'prequel-base';
    }

    const ownTitles = [englishTitle, romajiTitle].filter(Boolean) as string[];
    const prequelFlat = prequelTitles.flatMap(
      (t) => [t.english, t.romaji].filter(Boolean) as string[],
    );

    // Orden de intentos (se para en el primero que acierte)
    const candidates: Candidate[] = [];

    // 1. Títulos propios con año (como antes)
    for (const t of ownTitles) {
      candidates.push({
        title: t,
        year,
        romaji: romajiTitle,
        english: englishTitle,
        via: 'own',
      });
    }

    // 2. Título propio sin sufijo de temporada, sin año (series: todas las temporadas viven en una sola entrada)
    if (!isMovie) {
      for (const t of ownTitles) {
        const base = this.stripSeasonSuffix(t);
        if (base) {
          candidates.push({
            title: base,
            year: null,
            romaji: base,
            english: null,
            via: 'own-base',
          });
        }
      }
    }

    // 3. Títulos de precuela/padre, sin año (como antes)
    for (const t of prequelFlat) {
      candidates.push({
        title: t,
        year: null,
        romaji: t,
        english: null,
        via: 'prequel',
      });
    }

    // 4. Precuelas sin sufijo de temporada
    if (!isMovie) {
      for (const t of prequelFlat) {
        const base = this.stripSeasonSuffix(t);
        if (base) {
          candidates.push({
            title: base,
            year: null,
            romaji: base,
            english: null,
            via: 'prequel-base',
          });
        }
      }
    }

    // Sin repetidos y con un tope para no abusar de TMDB
    const seen = new Set<string>();
    const unique = candidates
      .filter((c) => {
        const key = `${c.title.toLowerCase()}|${c.year ?? ''}`;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, 8);

    let failures = 0;

    for (const c of unique) {
      try {
        const id = await this.searchTmdbTitle(
          c.title,
          c.year,
          countryOfOrigin,
          c.romaji,
          c.english,
          isMovie,
          endpoint,
        );
        if (id) {
          this.logger.info('TMDB match found', {
            title: c.title,
            tmdbId: id,
            mediaType,
            via: c.via,
          });
          return { id, mediaType };
        }
      } catch (err) {
        failures += 1;
        this.logger.warn('TMDB search failed for title', {
          title: c.title,
          error: describeError(err),
        });
      }
    }

    // Sin coincidencia. Si además alguna búsqueda falló, no podemos afirmar
    // que "no exista": lo tratamos como fallo temporal para reintentar pronto.
    if (failures > 0) {
      throw new ServiceUnavailableException(
        'TMDB falló en alguna búsqueda y no hubo coincidencia.',
      );
    }

    this.logger.warn('TMDB: no entry found', {
      englishTitle,
      romajiTitle,
      year,
    });
    return null;
  }

  // ── Private: Build response ───────────────────────────────────────

  private buildDetailResponse(
    media: AnilistMediaDetail,
    tenrai: TenraiBundle | null,
    themes: AnimeThemeItem[] | null,
    tmdb: TmdbBundle | null,
    anilistTrailer: { id: string; site: string; thumbnail: string } | null,
    unavailable: AnimeDetailBlock[],
  ): AnimeDetailResponse {
    // Tags sin spoilers
    const tags = media.tags
      .filter((t) => !t.isGeneralSpoiler && !t.isMediaSpoiler && !t.isAdult)
      .map((t) => ({
        id: t.id,
        name: t.name,
        description: t.description,
        category: t.category,
        rank: t.rank,
      }));

    // Relaciones sin adult
    const relations: AnimeRelation[] = media.relations.edges
      .filter((e) => !e.node.isAdult)
      .map((e) => ({
        id: e.node.id,
        title: {
          romaji: e.node.title.romaji,
          english: e.node.title.english ?? null,
        },
        coverImage: e.node.coverImage.large,
        format: e.node.format ?? null,
        status: e.node.status ?? null,
        relationType: e.relationType,
        type: e.node.type,
      }));

    // Personajes — AniList ya los devuelve ordenados: MAIN primero
    const characters: AnimeCharacter[] = media.characters.edges.map((e) => ({
      id: e.node.id,
      name: e.node.name.full,
      image: e.node.image.large,
      role: e.role,
    }));

    // Recomendaciones sin adult
    const recommendations: AnimeRecommendation[] = media.recommendations.nodes
      .filter((n) => n.mediaRecommendation && !n.mediaRecommendation.isAdult)
      .map((n) => ({
        id: n.mediaRecommendation!.id,
        title: {
          romaji: n.mediaRecommendation!.title.romaji,
          english: n.mediaRecommendation!.title.english ?? null,
        },
        coverImage: n.mediaRecommendation!.coverImage.large,
        format: n.mediaRecommendation!.format ?? null,
        averageScore: n.mediaRecommendation!.averageScore ?? null,
        type: n.mediaRecommendation!.type,
      }));

    // Tenrai: noticias
    const news: AnimeNewsItem[] | null =
      tenrai?.news?.data.map((n) => ({
        malId: n.mal_id,
        title: n.title,
        url: n.url,
        imageUrl: n.images?.jpg?.image_url ?? null,
        date: n.date,
        authorUsername: n.author_username,
        intro: n.intro,
      })) ?? null;

    // Tenrai: imágenes extra
    const pictures: AnimePicture[] | null =
      tenrai?.pictures?.data.map((p) => ({
        jpg: p.jpg.large_image_url ?? p.jpg.image_url ?? '',
        webp: p.webp?.large_image_url ?? p.webp?.image_url ?? null,
      })) ?? null;

    // Tenrai: reseñas (sin spoilers, máximo 10 = primera página recortada)
    const reviews: AnimeReview[] | null =
      tenrai?.reviews?.data
        .filter((r) => !r.is_spoiler)
        .slice(0, 10)
        .map((r) => ({
          malId: r.mal_id,
          url: r.url,
          date: r.date,
          review: r.review,
          score: r.score,
          tags: r.tags,
          episodesWatched: r.episodes_watched ?? null,
          user: {
            username: r.user.username,
            url: r.user.url,
            imageUrl: r.user.images?.jpg?.image_url ?? null,
          },
        })) ?? null;

    // Tenrai: vídeos promocionales (solo si AniList no tiene tráiler)
    const promoVideos: AnimePromoVideo[] | null = (() => {
      // Con tráiler de AniList no mezclamos: el frontend mostrará ese tráiler
      if (anilistTrailer) return null;
      // Extrae el ID de cualquier forma en que YouTube lo proporcione,
      // priorizando embed_url porque es el único campo que Tenrai rellena
      const extractYoutubeId = (
        str: string | null | undefined,
      ): string | null => {
        if (!str) return null;
        // /embed/VIDEO_ID?...
        const embed = str.match(/\/embed\/([a-zA-Z0-9_-]{11})/);
        if (embed) return embed[1];
        // ?v=VIDEO_ID o youtu.be/VIDEO_ID
        const watch = str.match(/(?:v=|youtu\.be\/)([a-zA-Z0-9_-]{11})/);
        if (watch) return watch[1];
        // ID desnudo de 11 caracteres
        if (/^[a-zA-Z0-9_-]{11}$/.test(str)) return str;
        return null;
      };

      const promo: AnimePromoVideo[] =
        tenrai?.videos?.data?.promo
          ?.map((v) => {
            const youtubeId =
              extractYoutubeId(v.trailer.youtube_id) ??
              extractYoutubeId(v.trailer.embed_url) ??
              extractYoutubeId(v.trailer.url);
            if (!youtubeId) return null;
            return {
              title: v.title || 'Trailer',
              youtubeId,
              url: `https://www.youtube.com/watch?v=${youtubeId}`,
              thumbnail: `https://img.youtube.com/vi/${youtubeId}/hqdefault.jpg`,
            };
          })
          .filter((v): v is AnimePromoVideo => v !== null) ?? [];

      const all = [...promo];
      return all.length ? all : null;
    })();

    // Posters: máx. 50
    const posters: string[] | null =
      tmdb?.images?.posters
        ?.filter((p) => p.iso_639_1 === 'en' || p.iso_639_1 === null)
        ?.slice(0, 40)
        .map((p) => `${this.TMDB_POSTER_BASE}${p.file_path}`) ?? null;

    // Backdrops: máx. 50
    const backdrops: string[] | null =
      tmdb?.images?.backdrops
        ?.slice(0, 20)
        ?.map((b) => `${this.TMDB_BACKDROP_BASE}${b.file_path}`) ?? null;

    // TMDB: sinopsis en español
    const descriptionEs: string | null = tmdb?.detail?.overview || null;

    return {
      id: media.id,
      idMal: media.idMal ?? null,
      title: {
        romaji: media.title.romaji,
        english: media.title.english ?? null,
        native: media.title.native ?? null,
      },
      coverImage: {
        large: media.coverImage.large,
        extraLarge: media.coverImage.extraLarge,
        color: media.coverImage.color ?? null,
      },
      bannerImage: media.bannerImage ?? null,
      format: media.format ?? null,
      status: media.status ?? null,
      episodes: media.episodes ?? null,
      duration: media.duration ?? null,
      source: media.source ?? null,
      season: media.season ?? null,
      seasonYear: media.seasonYear ?? null,
      startDate: media.startDate,
      endDate: media.endDate,
      countryOfOrigin: media.countryOfOrigin ?? null,
      averageScore: media.averageScore ?? null,
      meanScore: media.meanScore ?? null,
      popularity: media.popularity ?? null,
      favourites: media.favourites ?? null,
      genres: media.genres,
      tags,
      description: media.description ?? null,
      studios: media.studios.nodes.map((s) => ({ id: s.id, name: s.name })),
      trailer: anilistTrailer,
      relations,
      characters,
      recommendations,
      externalLinks: media.externalLinks,
      // Datos externos (nullable)
      news: news?.length ? news : null,
      pictures: pictures?.length ? pictures : null,
      reviews: reviews?.length ? reviews : null,
      promoVideos: promoVideos?.length ? promoVideos : null,
      themes: themes?.length ? themes : null,
      descriptionEs,
      posters: posters?.length ? posters : null,
      backdrops: backdrops?.length ? backdrops : null,
      unavailable,
    };
  }

  // ── Private: Helpers ──────────────────────────────────────────────

  private resolveSearchVariables(dto: SearchAnimeDto): Record<string, unknown> {
    const {
      query,
      quickFilter,
      sort,
      season,
      seasonYear,
      formats,
      statuses,
      genres,
      page,
      perPage,
    } = dto;

    // Valores por defecto del quickFilter
    let resolvedSorts: string[] = query
      ? [AnimeSort.POPULARITY_DESC]
      : [AnimeSort.TRENDING_DESC];
    let resolvedSeason: string | undefined;
    let resolvedSeasonYear: number | undefined;
    let resolvedStatuses: string[] | undefined;

    if (quickFilter) {
      switch (quickFilter) {
        case QuickFilter.TOP_ANIME:
          resolvedSorts = [AnimeSort.SCORE_DESC];
          break;
        case QuickFilter.CURRENT_SEASON: {
          const current = this.getCurrentSeason();
          resolvedSeason = current.season;
          resolvedSeasonYear = current.year;
          resolvedSorts = [AnimeSort.POPULARITY_DESC];
          break;
        }
        case QuickFilter.TOP_AIRING:
          resolvedStatuses = ['RELEASING'];
          resolvedSorts = [AnimeSort.SCORE_DESC];
          break;
        case QuickFilter.TOP_UPCOMING:
          resolvedStatuses = ['NOT_YET_RELEASED'];
          resolvedSorts = [AnimeSort.POPULARITY_DESC];
          break;
        default:
          resolvedSorts = [AnimeSort.TRENDING_DESC];
      }
    }

    // Los filtros del usuario siempre sobreescriben el quickFilter
    if (sort) resolvedSorts = [sort];
    if (season) resolvedSeason = season;
    if (seasonYear) resolvedSeasonYear = seasonYear;
    if (statuses?.length) resolvedStatuses = statuses;

    return {
      page: page ?? 1,
      perPage: perPage ?? 20,
      ...(query ? { search: query } : {}),
      sort: resolvedSorts,
      ...(resolvedSeason ? { season: resolvedSeason } : {}),
      ...(resolvedSeasonYear ? { seasonYear: resolvedSeasonYear } : {}),
      ...(formats?.length ? { format_in: formats } : {}),
      ...(resolvedStatuses?.length ? { status_in: resolvedStatuses } : {}),
      ...(genres?.length ? { genre_in: genres } : {}),
    };
  }

  private getCurrentSeason(): { season: AnimeSeason; year: number } {
    const month = new Date().getMonth() + 1;
    const year = new Date().getFullYear();
    let season: AnimeSeason;
    if (month <= 3) season = AnimeSeason.WINTER;
    else if (month <= 6) season = AnimeSeason.SPRING;
    else if (month <= 9) season = AnimeSeason.SUMMER;
    else season = AnimeSeason.FALL;
    return { season, year };
  }

  private buildCacheKey(
    prefix: string,
    params: Record<string, unknown>,
  ): string {
    const sorted = Object.entries(params)
      .filter(([, v]) => v !== undefined && v !== null)
      .sort(([a], [b]) => a.localeCompare(b));
    return `${prefix}:${JSON.stringify(sorted)}`;
  }

  /**
   * Una tarjeta por versión (entry). Sin duplicados:
   *  - misma URL de vídeo → se fusionan (conservando spoiler/nsfw si alguna lo tenía)
   *  - mismo tipo + canción + episodios + versión → se descarta la repetida
   */
  private mapAnimeThemes(themes: AnimeThemesTheme[]): AnimeThemeItem[] {
    const sortedThemes = [...themes].sort(
      (a, b) =>
        (a.type === 'OP' ? 0 : 1) - (b.type === 'OP' ? 0 : 1) ||
        (a.sequence ?? 0) - (b.sequence ?? 0),
    );

    const byLink = new Map<string, AnimeThemeItem>();
    const seenKeys = new Set<string>();
    const result: AnimeThemeItem[] = [];

    for (const theme of sortedThemes) {
      const entries = [...(theme.entries ?? [])].sort(
        (a, b) => (a.version ?? 1) - (b.version ?? 1),
      );
      const hasSeveralVersions = entries.length > 1;

      for (const entry of entries) {
        const video = this.pickBestVideo(entry.videos?.nodes ?? []);
        const [videoUrl, ...fallbackUrls] = video
          ? this.buildThemeVideoUrls(video)
          : [];
        if (!videoUrl) continue; // sin vídeo no hay nada que enseñar

        const spoiler = entry.spoiler === true;
        const nsfw = entry.nsfw === true;

        // Mismo archivo ya añadido por otra versión/tema
        const existing = byLink.get(videoUrl);
        if (existing) {
          existing.spoiler = existing.spoiler || spoiler;
          existing.nsfw = existing.nsfw || nsfw;
          continue;
        }

        const songTitle = theme.song?.title?.romaji?.trim() || null;
        const episodes = entry.episodes?.trim() || null;
        const version = entry.version ?? null;

        const key = [
          theme.type,
          (songTitle ?? theme.slug).toLowerCase(),
          episodes ?? '',
          version ?? '',
        ].join('|');
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);

        const item: AnimeThemeItem = {
          id: `${theme.slug}-${String(entry.id)}`,
          slug: theme.slug,
          type: theme.type,
          label: this.buildThemeLabel(
            theme.slug,
            hasSeveralVersions ? version : null,
            songTitle,
            episodes,
          ),
          songTitle,
          episodes,
          version,
          videoUrl,
          spoiler,
          nsfw,
          fallbackUrls,
        };

        byLink.set(videoUrl, item);
        result.push(item);
      }
    }

    return result;
  }

  /** Prefiere la versión sin créditos (nc) con mayor resolución; si no hay, la mayor resolución. */
  private pickBestVideo(videos: AnimeThemesVideo[]): AnimeThemesVideo | null {
    const usable = videos.filter((v) => v.link || v.basename);
    if (usable.length === 0) return null;

    const noCredits = usable.filter((v) => v.nc === true);
    const pool = noCredits.length > 0 ? noCredits : usable;

    return pool.reduce((best, v) =>
      (v.resolution ?? 0) > (best.resolution ?? 0) ? v : best,
    );
  }

  /**
   * URLs candidatas por orden de preferencia: basename, link en https y link original.
   * El formato de `link` ya cambió una vez sin aviso.
   */
  private buildThemeVideoUrls(video: AnimeThemesVideo): string[] {
    const urls: string[] = [];

    if (video.basename) {
      const file = video.basename.endsWith('.webm')
        ? video.basename
        : `${video.basename}.webm`;
      urls.push(`https://v.animethemes.moe/${file}`);
    }
    if (video.link) {
      urls.push(video.link.replace(/^http:/, 'https:'), video.link);
    }

    return [...new Set(urls)];
  }

  /** "OP1 · Yuusha (ep. 1-16)" / "ED1 v3 · Aoi (ep. 28)" */
  private buildThemeLabel(
    slug: string,
    versionToShow: number | null,
    songTitle: string | null,
    episodes: string | null,
  ): string {
    let label = slug;
    if (versionToShow !== null) label += ` v${versionToShow}`;
    if (songTitle) label += ` · ${songTitle}`;
    if (episodes) label += ` (ep. ${episodes})`;
    return label;
  }

  private async searchTmdbTitle(
    title: string,
    year: number | null,
    countryOfOrigin: string | null,
    romajiTitle: string,
    englishTitle: string | null,
    isMovie: boolean,
    endpoint: string,
  ): Promise<number | null> {
    const params: Record<string, unknown> = {
      query: title,
      language: 'es-ES',
    };
    if (year)
      params[isMovie ? 'primary_release_year' : 'first_air_date_year'] = year;

    if (isMovie) {
      const res = await this.tmdb.get<TmdbMovieSearchResponse>(
        endpoint,
        params,
      );
      this.logger.info('TMDB movie search', {
        title,
        total: res.results.length,
      });
      return (
        this.findBestTmdbMovieMatch(
          res.results,
          year,
          romajiTitle,
          englishTitle,
        )?.id ?? null
      );
    }

    const res = await this.tmdb.get<TmdbSearchResponse>(endpoint, params);
    this.logger.info('TMDB search', { title, total: res.results.length });
    return (
      this.findBestTmdbMatch(
        res.results,
        year,
        romajiTitle,
        englishTitle,
        countryOfOrigin,
      )?.id ?? null
    );
  }

  private findBestTmdbMovieMatch(
    results: TmdbMovieSearchResult[],
    year: number | null,
    romajiTitle: string,
    englishTitle: string | null,
  ): TmdbMovieSearchResult | null {
    if (!results.length) return null;
    const ANIMATION_GENRE_ID = 16;

    const scored = results.map((r) => {
      let score = 0;

      if (r.genre_ids?.includes(ANIMATION_GENRE_ID)) score += 3;
      else score -= 10;

      if (r.original_language === 'ja') score += 2;

      if (year && r.release_date) {
        const releaseYear = new Date(r.release_date).getFullYear();
        if (releaseYear === year) score += 4;
        else if (Math.abs(releaseYear - year) <= 1) score += 1;
        else score -= 5;
      }

      const name = r.title?.toLowerCase() ?? '';
      const romaji = romajiTitle.toLowerCase();
      const english = englishTitle?.toLowerCase() ?? '';
      if (name === romaji || name === english) score += 4;
      else if (name.includes(romaji) || romaji.includes(name)) score += 2;
      else if (english && (name.includes(english) || english.includes(name)))
        score += 2;
      else score -= 3;

      return { result: r, score };
    });

    scored.sort((a, b) => b.score - a.score);
    const best = scored[0];
    if (best.score < 0) {
      this.logger.debug('TMDB movie: low score, rejecting', {
        title: best.result.title,
        score: best.score,
      });
      return null;
    }
    return best.result;
  }

  private findBestTmdbMatch(
    results: TmdbSearchResult[],
    year: number | null,
    romajiTitle: string,
    englishTitle: string | null,
    countryOfOrigin: string | null,
  ): TmdbSearchResult | null {
    if (!results.length) return null;

    const ANIMATION_GENRE_ID = 16;

    const scored = results.map((r) => {
      let score = 0;

      // Solo contenido de animación
      if (r.genre_ids?.includes(ANIMATION_GENRE_ID)) score += 3;
      else score -= 10; // penalización fuerte si no es animación

      // País de origen
      if (countryOfOrigin && r.origin_country?.includes(countryOfOrigin))
        score += 2;

      // Año de emisión (tolerancia ±1)
      if (year && r.first_air_date) {
        const airYear = new Date(r.first_air_date).getFullYear();
        if (airYear === year) score += 4;
        else if (airYear === year - 1 || airYear === year + 1) score += 1;
        else score -= 5;
      }

      // Similitud de título
      const name = r.name?.toLowerCase() ?? '';
      const romaji = romajiTitle.toLowerCase();
      const english = englishTitle?.toLowerCase() ?? '';
      if (name === romaji || name === english) score += 4;
      else if (name.includes(romaji) || romaji.includes(name)) score += 2;
      else if (english && (name.includes(english) || english.includes(name)))
        score += 2;
      else score -= 3;

      return { result: r, score };
    });

    scored.sort((a, b) => b.score - a.score);

    const best = scored[0];
    if (best.score < 0) {
      this.logger.debug('TMDB: best match scored too low, rejecting', {
        title: best.result.name,
        score: best.score,
      });
      return null;
    }

    return best.result;
  }

  /**
   * Devuelve el tráiler de AniList solo si es de YouTube y su id es válido.
   * Algunos ids llegan con caracteres de control (p. ej. "LHtdKWJdif4\t").
   */
  private sanitizeTrailer(
    trailer: { id: string; site: string; thumbnail: string } | null,
  ): { id: string; site: string; thumbnail: string } | null {
    if (!trailer || trailer.site?.toLowerCase() !== 'youtube') return null;

    const id = trailer.id?.trim();
    if (!id || !/^[\w-]{11}$/.test(id)) return null;

    return { id, site: 'youtube', thumbnail: trailer.thumbnail };
  }

  /**
   * Quita sufijos de temporada del final del título:
   * "OSHI NO KO Season 3" → "OSHI NO KO", "[Oshi no Ko] 3rd Season" → "[Oshi no Ko]".
   * Devuelve null si no hay nada que quitar.
   */
  private stripSeasonSuffix(title: string): string | null {
    const patterns = [
      /\s+(?:the\s+)?final\s+season$/i,
      /\s+\d+(?:st|nd|rd|th)\s+season$/i,
      /\s+season\s+\d+$/i,
      /\s+(?:part|cour)\s+\d+$/i,
      /\s+(?:ii|iii|iv)$/i,
    ];

    let result = title.trim();
    let changed = true;
    while (changed) {
      changed = false;
      for (const pattern of patterns) {
        const next = result
          .replace(pattern, '')
          .replace(/[\s:–-]+$/, '')
          .trim();
        if (next !== result && next.length > 0) {
          result = next;
          changed = true;
        }
      }
    }

    return result !== title.trim() ? result : null;
  }
}
