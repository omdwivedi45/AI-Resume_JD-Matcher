import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import configuration from './config/configuration';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const cfg = configuration();
  configureApp(app);

  await app.listen(cfg.port);
  new Logger('Bootstrap').log(
    `API on http://localhost:${cfg.port}/api (docs: /api/docs)`,
  );
}
void bootstrap();
