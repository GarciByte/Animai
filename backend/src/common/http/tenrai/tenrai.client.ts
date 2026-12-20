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

// Tenrai: 4 peticiones/segundo y 120/minuto. 300 ms entre llamadas
// (~3,3/s) deja margen sobre el límite por segundo.
const MIN_GAP_MS = 300;
// Si para llamar hubiera que esperar más que esto, mejor fallar rápido
// (el servicio trata Tenrai como fuente opcional).
const MAX_QUEUE_WAIT_MS = 6_000;
// Tras un 429 solo reintentamos si nos piden esperar poco
const MAX_RETRY_WAIT_SECONDS = 3;
const DEFAULT_RETRY_SECONDS = 1;
const DEFAULT_TIMEOUT_MS = 8_000;

interface TenraiGetOptions {
  timeoutMs?: number;
}

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

@Injectable()
export class TenraiClient {
  private readonly http: AxiosInstance;

  // Próximo instante (ms) en el que se puede lanzar una llamada
  private nextSlot = 0;
  // Instante hasta el que no llamamos a Tenrai tras un 429 largo
  private blockedUntil = 0;

  constructor(
    private readonly config: ConfigService,
    @Inject(WINSTON_MODULE_PROVIDER) private readonly logger: Logger,
  ) {
    this.http = axios.create({
      baseURL: this.config.get<string>('tenrai.apiUrl'),
      headers: { Accept: 'application/json' },
      timeout: DEFAULT_TIMEOUT_MS,
    });
  }

  /**
   * GET a Tenrai. Devuelve el cuerpo completo de la respuesta
   * (el equivalente a lo que antes devolvía TenraiClient).
   */
  async get<T>(
    path: string,
    params?: Record<string, unknown>,
    options: TenraiGetOptions = {},
  ): Promise<T> {
    this.assertNotBlocked();
    await this.waitForTurn();

    try {
      return await this.request<T>(path, params, options);
    } catch (err) {
      // Un único reintento si Tenrai nos dice que esperemos poco
      if (axios.isAxiosError(err) && err.response?.status === 429) {
        const retryAfter = getRetryAfterSeconds(err) ?? DEFAULT_RETRY_SECONDS;

        if (retryAfter <= MAX_RETRY_WAIT_SECONDS) {
          this.logger.warn(
            `Tenrai: 429 en ${path}, reintento en ${retryAfter} s`,
          );
          await sleep(retryAfter * 1000);
          await this.waitForTurn();

          try {
            return await this.request<T>(path, params, options);
          } catch (retryErr) {
            throw this.translateError(retryErr, path);
          }
        }
      }

      throw this.translateError(err, path);
    }
  }

  private async request<T>(
    path: string,
    params: Record<string, unknown> | undefined,
    options: TenraiGetOptions,
  ): Promise<T> {
    const response = await this.http.get<T>(path, {
      params,
      timeout: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    });
    return response.data;
  }

  // ── Ritmo de llamadas ─────────────────────────────────────────────

  /** Reserva un hueco y espera a que llegue su turno. */
  private async waitForTurn(): Promise<void> {
    const now = Date.now();
    const slot = Math.max(now, this.nextSlot);
    const wait = slot - now;

    if (wait > MAX_QUEUE_WAIT_MS) {
      throw new ServiceUnavailableException(
        'Tenrai está saturado ahora mismo.',
      );
    }

    this.nextSlot = slot + MIN_GAP_MS;
    if (wait > 0) await sleep(wait);
  }

  private assertNotBlocked(): void {
    const remainingMs = this.blockedUntil - Date.now();
    if (remainingMs > 0) {
      throw new UpstreamRateLimitedException(
        'Tenrai',
        Math.ceil(remainingMs / 1000),
      );
    }
  }

  // ── Traducción de errores ─────────────────────────────────────────

  private translateError(err: unknown, path: string): HttpException {
    if (err instanceof HttpException) return err;

    if (axios.isAxiosError(err)) {
      const status = err.response?.status;

      // Sin respuesta: timeout, DNS, conexión rechazada…
      if (status === undefined) {
        return new ServiceUnavailableException(
          'No se pudo conectar con Tenrai.',
        );
      }

      if (status === 429) {
        const seconds = getRetryAfterSeconds(err) ?? 60;
        const alreadyBlocked = this.blockedUntil > Date.now();
        this.blockedUntil = Date.now() + seconds * 1000;
        if (!alreadyBlocked) {
          this.logger.warn(
            `Tenrai: límite de peticiones alcanzado, pausa de ${seconds} s`,
          );
        }
        return new UpstreamRateLimitedException('Tenrai', seconds);
      }

      if (status === 404) {
        return new NotFoundException('No encontrado en Tenrai.');
      }

      this.logger.warn(
        `Tenrai: respuesta de error en ${path}`,
        describeError(err),
      );
      return new BadGatewayException('Tenrai devolvió un error inesperado.');
    }

    this.logger.error(
      `Tenrai: error inesperado en ${path}`,
      describeError(err),
    );
    return new BadGatewayException('Error inesperado al consultar Tenrai.');
  }
}
