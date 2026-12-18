import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AnalysisController } from './analysis/analysis.controller';
import { IntakeService } from './analysis/intake.service';
import { PipelineService } from './analysis/pipeline.service';
import { APP_CONFIG } from './config/config.constants';
import configuration from './config/configuration';
import { HealthController } from './health/health.controller';
import { GeminiService } from './llm/gemini.service';

@Global()
@Module({
  providers: [{ provide: APP_CONFIG, useFactory: () => configuration() }],
  exports: [APP_CONFIG],
})
class AppConfigModule {}

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', '../../.env'],
    }),
    AppConfigModule,
    ThrottlerModule.forRootAsync({
      useFactory: () => [
        { ttl: 60_000, limit: configuration().limits.throttlePerMinute },
      ],
    }),
  ],
  controllers: [AnalysisController, HealthController],
  providers: [
    GeminiService,
    IntakeService,
    PipelineService,
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})
export class AppModule {}
