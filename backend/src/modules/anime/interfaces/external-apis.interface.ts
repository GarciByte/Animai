// ── Tenrai ────────────────────────────────────────────────────────

export interface TenraiImage {
  image_url: string | null;
  large_image_url: string | null;
}

export interface TenraiNewsItem {
  mal_id: number;
  title: string;
  url: string;
  images: { jpg: TenraiImage } | null;
  date: string;
  author_username: string;
  intro: string;
}

export interface TenraiNewsResponse {
  data: TenraiNewsItem[];
}

export interface TenraiPictureItem {
  jpg: TenraiImage;
  webp: TenraiImage | null;
}

export interface TenraiPicturesResponse {
  data: TenraiPictureItem[];
}

export interface TenraiReviewItem {
  mal_id: number;
  url: string;
  date: string;
  review: string;
  score: number;
  tags: string[];
  is_spoiler: boolean;
  episodes_watched: number | null;
  user: {
    username: string;
    url: string;
    images: { jpg: TenraiImage } | null;
  };
}

export interface TenraiReviewsResponse {
  data: TenraiReviewItem[];
}

export interface TenraiPromoItem {
  title: string;
  trailer: {
    youtube_id: string | null;
    url: string | null;
    embed_url: string | null;
    images: {
      image_url: string | null;
      maximum_image_url: string | null;
    } | null;
  };
}

export interface TenraiMusicVideoItem {
  title: string;
  video: {
    youtube_id: string | null;
    url: string | null;
    embed_url: string | null;
    images: { maximum_image_url: string | null } | null;
  };
  meta: { title: string | null; author: string | null };
}

export interface TenraiVideosResponse {
  data: {
    promo: TenraiPromoItem[];
    music_videos: TenraiMusicVideoItem[];
  };
}

// ── AnimeThemes (GraphQL) ────────────────────────────────────────

export interface AnimeThemesVideo {
  link: string | null;
  basename: string | null;
  resolution: number | null;
  nc: boolean | null;
}

export interface AnimeThemesEntry {
  id: string | number;
  episodes: string | null;
  nsfw: boolean | null;
  spoiler: boolean | null;
  version: number | null;
  videos: { nodes: AnimeThemesVideo[] } | null;
}

export interface AnimeThemesTheme {
  sequence: number | null;
  slug: string;
  type: 'OP' | 'ED';
  song: { title: { romaji: string | null } | null } | null;
  entries: AnimeThemesEntry[] | null;
}

export interface AnimeThemesAnime {
  slug: string;
  themes: AnimeThemesTheme[] | null;
}

// filterAnimeByExternalSite → lista (vacía si no existe; NO es un error)
export interface AnimeThemesByExternalSiteResponse {
  filterAnimeByExternalSite: AnimeThemesAnime[];
}

// anime(slug: …) → null si no existe
export interface AnimeThemesBySlugResponse {
  anime: AnimeThemesAnime | null;
}

export interface AnimeThemesSearchResponse {
  search: {
    anime: {
      data: { slug: string; title: { romaji: string | null } | null }[];
    };
  };
}

// ── TMDB ─────────────────────────────────────────────────────────

export interface TmdbSearchResult {
  id: number;
  name: string;
  overview: string;
  first_air_date: string | null;
  poster_path: string | null;
  backdrop_path: string | null;
  genre_ids: number[];
  origin_country: string[];
}

export interface TmdbSearchResponse {
  results: TmdbSearchResult[];
  total_results: number;
}

export interface TmdbImageItem {
  file_path: string;
  width: number;
  height: number;
  iso_639_1: string | null;
}

export interface TmdbImagesResponse {
  id: number;
  backdrops: TmdbImageItem[];
  posters: TmdbImageItem[];
}

export interface TmdbTvDetail {
  id: number;
  name: string;
  overview: string;
}

export interface TmdbMovieSearchResult {
  id: number;
  title: string;
  release_date: string | null;
  genre_ids: number[];
  original_language: string;
}

export interface TmdbMovieSearchResponse {
  results: TmdbMovieSearchResult[];
}
