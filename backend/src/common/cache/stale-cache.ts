import { HttpException } from '@nestjs/common';
import { Logger } from 'winston';
import { describeError } from '../http/upstream-errors';
import { CacheService } from './cache.service';

interface StaleCacheOptions<T> {
  key: string;
  label: string; // para el log
  freshTtl: number; // segundos que el dato se considera fresco
  staleTtl: number; // segundos que se conserva la copia antigua (mayor que freshTtl)
  fetch: () => Promise<T>;
}

/**
 * Devuelve el dato fresco de caché; si no hay, lo pide a la fuente.
 * Si la fuente falla con un error temporal (5xx / límite de peticiones) y existe
 * una copia antigua, sirve esa. Un 404 u otro 4xx NUNCA usa la copia antigua.
 */
export async function getWithStaleFallback<T>(
  cache: CacheService,
  logger: Logger,
  opts: StaleCacheOptions<T>,
): Promise<T> {
  const fresh = await cache.get<T>(opts.key);
  if (fresh) return fresh;

  try {
    const value = await opts.fetch();
    await cache.set(opts.key, value, opts.freshTtl);
    await cache.set(`${opts.key}:stale`, value, opts.staleTtl);
    return value;
  } catch (err) {
    if (err instanceof HttpException && err.getStatus() >= 500) {
      const stale = await cache.get<T>(`${opts.key}:stale`);
      if (stale) {
        logger.warn(
          `${opts.label}: sirviendo copia antigua por fallo de la fuente`,
          {
            key: opts.key,
            error: describeError(err),
          },
        );
        return stale;
      }
    }
    throw err;
  }
}
