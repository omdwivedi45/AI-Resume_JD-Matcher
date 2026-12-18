import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class AnalyzeDto {
  @ApiPropertyOptional({
    description: 'Resume text (alternative to uploading a file)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(60_000)
  resumeText?: string;

  @ApiPropertyOptional({
    description: 'Job description text (alternative to uploading a file)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(60_000)
  jobText?: string;
}
