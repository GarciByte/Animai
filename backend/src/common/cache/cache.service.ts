import { CACHE_MANAGER } from '@nestjs/cache-manager';
import { Inject, Injectable } from '@nestjs/common';
import type { Cache } from 'cache-manager';

@Injectable()
export class CacheService {
  constructor(@Inject(CACHE_MANAGER) private cache: Cache) {}

  async get<T>(key: string): Promise<T | null> {
    return (await this.cache.get<T>(key)) ?? null;
  }

  async set(key: string, value: unknown, ttlSeconds?: number): Promise<void> {
    // cache-manager v5+ trabaja en milisegundos; el resto de la app usa segundos
    await this.cache.set(
      key,
      value,
      ttlSeconds !== undefined ? ttlSeconds * 1000 : undefined,
    );
  }

  async del(key: string): Promise<void> {
    await this.cache.del(key);
  }
}
