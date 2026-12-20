import {
  BadGatewayException,
  HttpException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import axios, { AxiosInstance } from 'axios';
import { WINSTON_MODULE_PROVIDER } from 'nest-winston';
import { Logger } from 'winston';
import {
  UpstreamRateLimitedException,
  describeError,
  getRetryAfterSeconds,
} from '../upstream-errors';

interface AnilistGraphqlError {
  message: string;
  status?: number;
}

interface AnilistGraphqlResponse<T> {
  data: T | null;
  errors?: AnilistGraphqlError[];
}

// AniList bloquea 1 minuto al superar su límite (30 peticiones/min en estado degradado)
const DEFAULT_COOLDOWN_SECONDS = 60;
const REQUEST_TIMEOUT_MS = 15_000;
// Aviso temprano en los logs cuando queda poco presupuesto
const LOW_BUDGET_THRESHOLD = 3;

@Injectable()
export class AnilistClient {
  private readonly http: AxiosInstance;

  // Instante (ms) hasta el que no llamamos a AniList tras recibir un 429
  private blockedUntil = 0;

  constructor(
    private readonly config: ConfigService,
    @Inject(WINSTON_MODULE_PROVIDER) private readonly logger: Logger,
  ) {
    this.http = axios.create({
      baseURL: this.config.get<string>('anilist.apiUrl'),
      headers: { 'Content-Type': 'application/json' },
      timeout: REQUEST_TIMEOUT_MS,
    });
  }

  async query<T>(graphqlQuery: string, variables?: object): Promise<T> {
    this.assertNotBlocked();

    try {
      const response = await this.http.post<AnilistGraphqlResponse<T>>('', {
        query: graphqlQuery,
        variables,
      });

      this.warnIfBudgetLow(response.headers['x-ratelimit-remaining']);

      const { data, errors } = response.data;

      // AniList normalmente responde con un 4xx real, pero por si acaso
      // también contemplamos errores GraphQL dentro de un 200.
      if (errors && errors.length > 0) {
        const status = errors
          .map((e) => e.status)
          .find((s): s is number => s !== undefined);
        throw this.toException(
          status ?? 502,
          null,
          errors.map((e) => e.message).join(', '),
        );
      }

      if (data === null) {
        throw new BadGatewayException('AniList devolvió una respuesta vacía.');
      }

      return data;
    } catch (err) {
      throw this.translateError(err);
    }
  }

  // ── Enfriamiento tras un 429 ──────────────────────────────────────

  private assertNotBlocked(): void {
    const remainingMs = this.blockedUntil - Date.now();
    if (remainingMs > 0) {
      throw new UpstreamRateLimitedException(
        'AniList',
        Math.ceil(remainingMs / 1000),
      );
    }
  }

  private startCooldown(seconds: number): void {
    const alreadyBlocked = this.blockedUntil > Date.now();
    this.blockedUntil = Date.now() + seconds * 1000;

    // Varias peticiones en vuelo pueden recibir el 429 a la vez:
    // solo registramos el aviso una vez por enfriamiento.
    if (!alreadyBlocked) {
      this.logger.warn(
        `AniList: límite de peticiones alcanzado, pausa de ${seconds} s`,
      );
    }
  }

  private warnIfBudgetLow(rawRemaining: unknown): void {
    const remaining =
      typeof rawRemaining === 'string' || typeof rawRemaining === 'number'
        ? Number(rawRemaining)
        : NaN;

    if (remaining <= LOW_BUDGET_THRESHOLD) {
      this.logger.warn(
        `AniList: quedan ${remaining} peticiones en esta ventana`,
      );
    }
  }

  // ── Traducción de errores ─────────────────────────────────────────

  private translateError(err: unknown): HttpException {
    // Las excepciones que ya hemos construido pasan tal cual
    if (err instanceof HttpException) return err;

    if (axios.isAxiosError<AnilistGraphqlResponse<unknown>>(err)) {
      const status = err.response?.status;

      // Sin respuesta: timeout, DNS, conexión rechazada…
      if (status === undefined) {
        this.logger.warn('AniList: no se pudo contactar', describeError(err));
        return new ServiceUnavailableException(
          'No se pudo conectar con AniList. Inténtalo de nuevo en unos segundos.',
        );
      }

      const detail = this.extractMessages(err.response?.data) ?? err.message;
      return this.toException(status, getRetryAfterSeconds(err), detail);
    }

    this.logger.error('AniList: error inesperado', describeError(err));
    return new BadGatewayException('Error inesperado al consultar AniList.');
  }

  private toException(
    status: number,
    retryAfter: number | null,
    detail: string,
  ): HttpException {
    if (status === 429) {
      const seconds = retryAfter ?? DEFAULT_COOLDOWN_SECONDS;
      this.startCooldown(seconds);
      return new UpstreamRateLimitedException('AniList', seconds);
    }

    if (status === 404) {
      return new NotFoundException('No encontrado en AniList.');
    }

    this.logger.error('AniList: respuesta de error', { status, detail });
    return new BadGatewayException('AniList devolvió un error inesperado.');
  }

  private extractMessages(
    body: AnilistGraphqlResponse<unknown> | undefined,
  ): string | null {
    if (!body || !Array.isArray(body.errors) || body.errors.length === 0)
      return null;
    return body.errors.map((e) => e.message).join(', ');
  }
}
