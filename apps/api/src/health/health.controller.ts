import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { GeminiService } from '../llm/gemini.service';

@ApiTags('health')
@Controller('health')
export class HealthController {
  constructor(private readonly gemini: GeminiService) {}

  @Get()
  health() {
    return {
      status: 'ok',
      uptimeSec: Math.round(process.uptime()),
      engine: this.gemini.enabled ? 'gemini' : 'heuristic',
      models: this.gemini.enabled ? this.gemini.models : [],
    };
  }
}
