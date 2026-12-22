import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { NextFunction, Request, Response } from 'express';
import { isbot } from 'isbot';
import { WINSTON_MODULE_NEST_PROVIDER } from 'nest-winston';
import { AppModule } from './app.module';

// Buscadores a los que sí se permite el acceso
const ALLOWED_BOTS = /googlebot|bingbot/i;

async function bootstrap() {
  // NestExpressApplication: da acceso a app.set() de Express
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bufferLogs: true, // Acumula logs hasta que Winston esté listo
  });

  // Reemplaza el logger interno de NestJS por Winston
  app.useLogger(app.get(WINSTON_MODULE_NEST_PROVIDER));

  // Detrás del proxy de Render, req.ip sería la IP del proxy y todos los
  // usuarios compartirían el mismo cupo del rate limit. TRUST_PROXY indica
  // cuántos proxies hay delante (0 = ninguno, como en local).
  const trustProxyHops = parseInt(process.env.TRUST_PROXY ?? '0', 10);
  if (trustProxyHops > 0) {
    app.set('trust proxy', trustProxyHops);
  }

  // Bloquea bots para que no gasten el cupo de las APIs externas
  app.use((req: Request, res: Response, next: NextFunction) => {
    // Los monitores de disponibilidad también son bots
    if (req.path === '/api/health') return next();

    const userAgent = req.headers['user-agent'] ?? '';
    const isBlocked =
      !userAgent || (isbot(userAgent) && !ALLOWED_BOTS.test(userAgent));

    if (isBlocked) {
      res.status(403).end();
      return;
    }

    next();
  });

  const config = app.get(ConfigService);

  // process.env.PORT tiene prioridad: Render lo inyecta automáticamente.
  // Si no existe (desarrollo local), cae al valor del .env, y si tampoco
  // existe ahí, usa 3001 como último recurso.
  const port = process.env.PORT ?? config.get<number>('port') ?? 3001;

  const frontendUrl =
    config.get<string>('frontendUrl') ?? 'http://localhost:3000';

  // CORS: permite llamadas desde el frontend
  app.enableCors({
    origin: frontendUrl,
    methods: ['GET', 'POST'],
  });

  // Prefijo global para todas las rutas: /api/anime, /api/character, etc.
  app.setGlobalPrefix('api');

  // Validación y transformación automática de DTOs
  app.useGlobalPipes(
    new ValidationPipe({
      transform: true, // convierte string → number en query params
      whitelist: true, // elimina propiedades no declaradas en el DTO
      forbidNonWhitelisted: false,
    }),
  );

  //  ── Swagger: solo en desarrollo ──────────────────────────────
  if (process.env.NODE_ENV !== 'production') {
    const { SwaggerModule, DocumentBuilder } = await import('@nestjs/swagger');

    const swaggerConfig = new DocumentBuilder()
      .setTitle('Animai API')
      .setDescription('Documentación de la API de Animai')
      .setVersion('1.0')
      .addTag('health', 'Estado del servidor')
      .addTag('anime', 'Búsqueda y detalles de animes')
      .addTag('characters', 'Búsqueda y detalles de personajes')
      .addTag('ai', 'Chat e análisis con IA')
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('docs', app, document);

    console.log(`📖 Swagger disponible en http://localhost:${port}/docs`);
  }

  // '0.0.0.0' es obligatorio en Render: sin esto el servidor escucha
  // solo en localhost interno y Render no puede enrutarle tráfico externo.
  // En local no afecta en nada, funciona igual.
  await app.listen(port, '0.0.0.0');
  const env = process.env.NODE_ENV ?? 'development';
  console.log(`[${env}] Backend corriendo en el puerto ${port}`);
}

bootstrap().catch((err) => {
  console.error('Error al arrancar la aplicación:', err);
  process.exit(1);
});
