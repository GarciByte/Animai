import { WinstonModuleOptions } from 'nest-winston';
import * as winston from 'winston';
import 'winston-daily-rotate-file';

const MAX_STRING_LENGTH = 1000;

// Claves que suelen contener objetos enormes o circulares
// (petición HTTP, sockets, configuración completa de axios…)
const HEAVY_KEYS = new Set([
  'request',
  'agent',
  'socket',
  'sockets',
  '_httpMessage',
  'config',
]);

/**
 * JSON.stringify que nunca lanza excepción: tolera referencias circulares,
 * recorta textos larguísimos y omite claves pesadas. Es una red de seguridad:
 * lo ideal sigue siendo no pasar objetos enormes al logger (ver describeError).
 */
function safeStringify(value: unknown): string {
  const seen = new WeakSet<object>();

  try {
    return JSON.stringify(value, (key: string, val: unknown): unknown => {
      if (HEAVY_KEYS.has(key)) return '[omitido]';
      if (typeof val === 'bigint') return val.toString();
      if (typeof val === 'string' && val.length > MAX_STRING_LENGTH) {
        return `${val.slice(0, MAX_STRING_LENGTH)}…`;
      }
      if (val instanceof Error) {
        return { name: val.name, message: val.message, stack: val.stack };
      }
      if (typeof val === 'object' && val !== null) {
        if (seen.has(val)) return '[circular o repetido]';
        seen.add(val);
      }
      return val;
    });
  } catch {
    return '"[meta no serializable]"';
  }
}

const logFormat = winston.format.combine(
  winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
  winston.format.printf(({ timestamp, level, message, ...meta }) => {
    const extra = Object.keys(meta).length ? ` ${safeStringify(meta)}` : '';
    return `[${String(timestamp)}] [${String(level).toUpperCase()}] ${String(message)}${extra}`;
  }),
);

export const winstonConfig: WinstonModuleOptions = {
  transports: [
    // Consola (siempre)
    new winston.transports.Console({
      format: winston.format.combine(winston.format.colorize(), logFormat),
    }),

    // Archivo rotativo — un .txt por día en Backend/logs/
    new winston.transports.DailyRotateFile({
      dirname: 'logs',
      filename: 'animai-%DATE%.txt',
      datePattern: 'YYYY-MM-DD',
      maxFiles: '14d',
      level: 'info',
      format: logFormat,
    }),

    // Archivo separado solo para errores
    new winston.transports.DailyRotateFile({
      dirname: 'logs',
      filename: 'animai-error-%DATE%.txt',
      datePattern: 'YYYY-MM-DD',
      maxFiles: '30d',
      level: 'error',
      format: logFormat,
    }),
  ],
};
