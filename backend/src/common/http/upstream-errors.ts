import { HttpException, HttpStatus } from '@nestjs/common';
import axios from 'axios';

/**
 * 503 para cuando una API externa nos limita las peticiones.
 * El mensaje (que llega al frontend) incluye los segundos de espera.
 */
export class UpstreamRateLimitedException extends HttpException {
  constructor(
    service: string,
    public readonly retryAfterSeconds: number,
  ) {
    super(
      {
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        error: 'Service Unavailable',
        message: `${service} está limitando las peticiones. Inténtalo de nuevo en ${retryAfterSeconds} s.`,
        retryAfter: retryAfterSeconds,
      },
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }
}

export interface ErrorSummary {
  message: string;
  status?: number;
  code?: string;
  method?: string;
  url?: string;
  retryAfter?: number;
}

/** Segundos indicados en la cabecera Retry-After (o null si no viene o no es un número). */
export function getRetryAfterSeconds(err: unknown): number | null {
  if (!axios.isAxiosError<unknown>(err)) return null;

  const raw: unknown = err.response?.headers?.['retry-after'];
  const value =
    typeof raw === 'string' || typeof raw === 'number' ? Number(raw) : NaN;

  return Number.isFinite(value) && value > 0 ? Math.ceil(value) : null;
}

/**
 * Resumen pequeño y seguro de cualquier error, para los logs.
 * Nunca registres el error de axios completo: arrastra la petición HTTP
 * entera (sockets, cabeceras, la query completa…) y ni siquiera se puede
 * serializar a JSON.
 */
export function describeError(err: unknown): ErrorSummary {
  if (axios.isAxiosError<unknown>(err)) {
    return {
      message: err.message,
      status: err.response?.status,
      code: err.code,
      method: err.config?.method?.toUpperCase(),
      url: `${err.config?.baseURL ?? ''}${err.config?.url ?? ''}`,
      retryAfter: getRetryAfterSeconds(err) ?? undefined,
    };
  }
  if (err instanceof Error) return { message: err.message };
  return { message: typeof err === 'string' ? err : 'Error desconocido' };
}
