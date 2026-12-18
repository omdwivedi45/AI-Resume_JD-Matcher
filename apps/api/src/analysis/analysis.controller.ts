import {
  Body,
  Controller,
  Post,
  Res,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import { AgentEvent } from '../common/types';
import { AnalyzeDto } from './analyze.dto';
import type { UploadedDoc } from './intake.service';
import { PipelineService } from './pipeline.service';

type Files = { resume?: UploadedDoc[]; job?: UploadedDoc[] };

const upload = FileFieldsInterceptor(
  [
    { name: 'resume', maxCount: 1 },
    { name: 'job', maxCount: 1 },
  ],
  {
    storage: memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024, files: 2 },
  },
);

@ApiTags('analysis')
@Controller('analyze')
export class AnalysisController {
  constructor(private readonly pipeline: PipelineService) {}

  /** One-shot analysis: returns the full AnalysisResult as JSON. */
  @Post()
  @ApiConsumes('multipart/form-data', 'application/json')
  @UseInterceptors(upload)
  analyze(@UploadedFiles() files: Files, @Body() body: AnalyzeDto) {
    return this.pipeline.run({
      resumeFile: files?.resume?.[0],
      jobFile: files?.job?.[0],
      resumeText: body.resumeText,
      jobText: body.jobText,
    });
  }

  /** Streaming analysis: Server-Sent Events, one AgentEvent per `data:` line. */
  @Post('stream')
  @ApiConsumes('multipart/form-data', 'application/json')
  @UseInterceptors(upload)
  async stream(
    @UploadedFiles() files: Files,
    @Body() body: AnalyzeDto,
    @Res() res: Response,
  ): Promise<void> {
    res.status(200).set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.flushHeaders();

    let open = true;
    res.on('close', () => (open = false));
    const send = (e: AgentEvent) => {
      if (open) res.write(`data: ${JSON.stringify(e)}\n\n`);
    };

    try {
      await this.pipeline.run(
        {
          resumeFile: files?.resume?.[0],
          jobFile: files?.job?.[0],
          resumeText: body.resumeText,
          jobText: body.jobText,
        },
        send,
      );
    } catch (e) {
      const message =
        (e as { response?: { message?: string | string[] } }).response
          ?.message ??
        (e as Error).message ??
        'Analysis failed';
      send({
        type: 'error',
        message: Array.isArray(message) ? message.join(', ') : message,
      });
    } finally {
      if (open) res.end();
    }
  }
}
