import { Module } from '@nestjs/common';
import { AnilistClient } from './anilist/anilist.client';
import { AnimeThemesClient } from './animethemes/animethemes.client';
import { OpenRouterClient } from './openrouter/openrouter.client';
import { TenraiClient } from './tenrai/tenrai.client';
import { TmdbClient } from './tmdb/tmdb.client';

@Module({
  providers: [
    AnilistClient,
    TenraiClient,
    TmdbClient,
    AnimeThemesClient,
    OpenRouterClient,
  ],
  exports: [
    AnilistClient,
    TenraiClient,
    TmdbClient,
    AnimeThemesClient,
    OpenRouterClient,
  ],
})
export class HttpClientsModule {}
