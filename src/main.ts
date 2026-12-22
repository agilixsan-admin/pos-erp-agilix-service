import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { DataSource } from 'typeorm';
import helmet from 'helmet';
import * as express from 'express';
import { AppModule } from './app.module';
import { AccessLogInterceptor } from './common/interceptors/access-log.interceptor';
import { ensureDatabaseExists } from './database/ensure-database';

async function bootstrap() {
  const logger = new Logger('Bootstrap');

  // Auto-verify/create database if missing (Dev/Staging only, manual in Production)
  await ensureDatabaseExists(logger);

  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const config = app.get(ConfigService);

  // Security headers — disable CSP and COEP for Swagger UI compatibility
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
    }),
  );

  // Request body size limit — prevent large payload attacks
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ limit: '1mb', extended: true }));

  // CORS
  const corsConfig = config.get<string>('cors') ?? '*';
  const corsOrigin =
    corsConfig === '*'
      ? true
      : corsConfig.includes(',')
        ? corsConfig.split(',').map((s) => s.trim().replace(/\/+$/, ''))
        : corsConfig.trim();

  app.enableCors({
    origin: corsOrigin,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: [
      'Content-Type',
      'Authorization',
      'x-request-id',
      'X-Outlet-Id',
      'x-outlet-id',
      'X-Requested-With',
      'Accept',
    ],
    exposedHeaders: ['x-request-id', 'set-cookie'],
  });

  // API versioning - allow /health to be probed directly at root path without version prefix
  app.setGlobalPrefix('api/v1', {
    exclude: ['health'],
  });
  app.enableShutdownHooks();
  // Access log
  app.useGlobalInterceptors(new AccessLogInterceptor());

  // Input validation
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  const port = config.get<number>('port') ?? 3000;
  const nodeEnv = config.get<string>('nodeEnv', 'development');

  // Generated OpenAPI docs (from controllers/DTOs via the nest-cli swagger
  // plugin). Enabled outside production, or in production with
  // SWAGGER_ENABLED=true. Served outside the api/v1 prefix; documented paths
  // still include the global prefix.
  const generatedDocsEnabled =
    nodeEnv !== 'production' || config.get<boolean>('swaggerEnabled', false);
  if (generatedDocsEnabled) {
    const openApiConfig = new DocumentBuilder()
      .setTitle('Agilix SAJI POS API')
      .setVersion('1.0')
      .addBearerAuth()
      .addSecurityRequirements('bearer')
      .build();
    const openApiDocument = SwaggerModule.createDocument(app, openApiConfig);
    SwaggerModule.setup('api/docs', app, openApiDocument, {
      jsonDocumentUrl: 'api/docs-json',
    });
  }
  const dbHost = config.get<string>('database.host', 'localhost');
  const dbPort = config.get<number>('database.port', 5432);
  const dbName = config.get<string>('database.name', 'aglix_pos');
  const storageDriver = config.get<string>('storage.driver', 's3');
  const storageEndpoint = config.get<string>(
    'storage.s3.endpoint',
    'http://localhost:9000',
  );
  const storageBucket = config.get<string>('storage.s3.bucket', 'aglix-pos');
  const qrisProvider = config.get<string>('payment.qrisProvider', 'mock');
  const dataSource = app.get(DataSource, { strict: false });

  await app.listen(port);

  logger.log(
    '================================================================',
  );
  logger.log(`  
    SAJI Backend Service [by Agilix Tech Solution] [${nodeEnv.toUpperCase()}]`);
  logger.log(
    '================================================================',
  );
  if (dataSource?.isInitialized) {
    logger.log(
      `  [Database]  CONNECTED -> PostgreSQL: ${dbName} (${dbHost}:${dbPort})`,
    );
  } else {
    logger.warn(`  [Database]  NOT CONNECTED or DataSource uninitialized`);
  }
  logger.log(
    `  [Storage]   ${storageDriver.toUpperCase()} (MinIO/S3) -> ${storageEndpoint}`,
  );
  logger.log(`              Target Bucket : "${storageBucket}"`);
  logger.log(
    `  [Payment]   Dynamic QRIS Provider : ${qrisProvider.toUpperCase()}`,
  );
  logger.log(`  [API Base]  http://localhost:${port}/api/v1`);
  if (generatedDocsEnabled) {
    logger.log(`  [OpenAPI]   http://localhost:${port}/api/docs`);
  }
  logger.log(
    '================================================================',
  );
}
void bootstrap();
