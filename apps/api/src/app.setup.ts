import { INestApplication, ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import compression from 'compression';
import helmet from 'helmet';
import configuration from './config/configuration';

/** Shared by main.ts and the e2e tests so both exercise the same HTTP stack. */
export function configureApp(app: INestApplication): void {
  const cfg = configuration();

  app.setGlobalPrefix('api');
  app.use(helmet());
  // Compression buffers SSE; skip the streaming route.
  app.use(
    compression({
      filter: (req, res) =>
        !req.url.includes('/analyze/stream') && compression.filter(req, res),
    }),
  );
  app.enableCors({ origin: cfg.corsOrigins, methods: ['GET', 'POST'] });
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.enableShutdownHooks();

  const doc = SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle('Resume ↔ JD Matcher API')
      .setVersion('1.0')
      .build(),
  );
  SwaggerModule.setup('api/docs', app, doc);
}
