import {
  BadGatewayException,
  HttpException,
  Inject,
  Injectable,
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

interface GraphqlError {
  message: string;
}

interface GraphqlResponse<T> {
  data?: T | null;
  errors?: GraphqlError[];
}

// AnimeThemes: 90 peticiones/min. Normalmente responde en 100-300 ms,
// pero hay picos de 3-6 s, así que damos margen sin esperar demasiado.
const REQUEST_TIMEOUT_MS = 8_000;
const DEFAULT_COOLDOWN_SECONDS = 60;
const LOW_BUDGET_THRESHOLD = 3;

// AnimeThemes pide que te identifiques: pon aquí el nombre de tu app y,
// si quieres, tu URL de Vercel o un contacto.
const USER_AGENT = 'Animai/1.0 (+https://animai-app.vercel.app/)';

@Injectable()
export class AnimeThemesClient {
  private readonly http: AxiosInstance;

  // Instante (ms) hasta el que no llamamos tras recibir un 429
  private blockedUntil = 0;

  constructor(
    private readonly config: ConfigService,
    @Inject(WINSTON_MODULE_PROVIDER) private readonly logger: Logger,
  ) {
    this.http = axios.create({
      baseURL: this.config.get<string>('animethemes.apiUrl'),
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'User-Agent': USER_AGENT,
      },
      timeout: REQUEST_TIMEOUT_MS,
    });
  }

  /** POST de una consulta GraphQL. Devuelve `data` o lanza una excepción de Nest. */
  async query<T>(graphqlQuery: string): Promise<T> {
    this.assertNotBlocked();

    try {
      const response = await this.http.post<GraphqlResponse<T>>('', {
        query: graphqlQuery,
      });

      this.warnIfBudgetLow(response.headers['x-ratelimit-remaining']);

      const { data, errors } = response.data;

      // GraphQL puede responder 200 con errores dentro
      if (errors && errors.length > 0) {
        this.logger.warn('AnimeThemes: la consulta devolvió errores', {
          errors: errors.map((e) => e.message),
        });
        throw new BadGatewayException('AnimeThemes rechazó la consulta.');
      }

      if (!data) {
        throw new BadGatewayException(
          'AnimeThemes devolvió una respuesta vacía.',
        );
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
        'AnimeThemes',
        Math.ceil(remainingMs / 1000),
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
        `AnimeThemes: quedan ${remaining} peticiones en esta ventana`,
      );
    }
  }

  // ── Traducción de errores ─────────────────────────────────────────

  private translateError(err: unknown): HttpException {
    if (err instanceof HttpException) return err;

    if (axios.isAxiosError<unknown>(err)) {
      const status = err.response?.status;

      // Sin respuesta: timeout, DNS, conexión rechazada…
      if (status === undefined) {
        this.logger.warn(
          'AnimeThemes: no se pudo contactar',
          describeError(err),
        );
        return new ServiceUnavailableException(
          'No se pudo conectar con AnimeThemes.',
        );
      }

      if (status === 429) {
        const seconds = getRetryAfterSeconds(err) ?? DEFAULT_COOLDOWN_SECONDS;
        const alreadyBlocked = this.blockedUntil > Date.now();
        this.blockedUntil = Date.now() + seconds * 1000;
        if (!alreadyBlocked) {
          this.logger.warn(
            `AnimeThemes: límite de peticiones alcanzado, pausa de ${seconds} s`,
          );
        }
        return new UpstreamRateLimitedException('AnimeThemes', seconds);
      }

      this.logger.warn('AnimeThemes: respuesta de error', describeError(err));
      return new BadGatewayException(
        'AnimeThemes devolvió un error inesperado.',
      );
    }

    this.logger.error('AnimeThemes: error inesperado', describeError(err));
    return new BadGatewayException(
      'Error inesperado al consultar AnimeThemes.',
    );
  }
}
