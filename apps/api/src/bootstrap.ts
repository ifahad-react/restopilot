import { type INestApplication, RequestMethod, VersioningType } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { toNodeHandler } from 'better-auth/node';
import express from 'express';
import helmet from 'helmet';
import { Logger } from 'nestjs-pino';
import { HEADERS } from '@restopilot/shared';
import { AppModule } from './app.module.js';
import { env } from './config/env.js';
import type { Auth } from './modules/auth/auth.js';
import { AUTH } from './modules/auth/auth.constants.js';
import { AUTH_BASE_PATH } from './modules/auth/auth.js';

/** Builds the HTTP application. Shared by main.ts and the e2e tests. */
export async function createApp(options: { logger?: boolean } = {}): Promise<INestApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: false, // Better Auth must read the raw body; JSON parsing is added after it
    bufferLogs: true,
    logger: options.logger === false ? false : undefined,
  });
  if (options.logger !== false) app.useLogger(app.get(Logger));

  app.set('trust proxy', 1); // behind Nginx
  app.use(helmet());
  app.enableCors({
    origin: env.WEB_ORIGIN,
    credentials: true,
    allowedHeaders: [
      'content-type',
      'authorization',
      HEADERS.tenant,
      HEADERS.branch,
      HEADERS.device,
      HEADERS.idempotencyKey,
      HEADERS.requestId,
    ],
    exposedHeaders: [HEADERS.requestId, 'idempotent-replayed', 'retry-after'],
  });

  // Better Auth owns /api/auth/* (sign-up, sign-in, sessions…).
  const auth = app.get<Auth>(AUTH);
  app.getHttpAdapter().getInstance().all(`${AUTH_BASE_PATH}/*splat`, toNodeHandler(auth));

  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: true, limit: '1mb' }));

  // REST API lives under /api/v1/...
  app.setGlobalPrefix('api', { exclude: [{ path: 'auth/(.*)', method: RequestMethod.ALL }] });
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
  app.enableShutdownHooks();
  return app;
}
