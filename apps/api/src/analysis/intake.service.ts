import {
  BadRequestException,
  Inject,
  Injectable,
  PayloadTooLargeException,
  UnprocessableEntityException,
} from '@nestjs/common';
import mammoth from 'mammoth';
import { APP_CONFIG } from '../config/config.constants';
import type { AppConfig } from '../config/configuration';
import { normalizeText } from './text.util';

export interface UploadedDoc {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

export interface ParsedDoc {
  fileName: string | null;
  text: string;
  truncated: boolean;
}

/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment */
// Import the lib file directly: the package index runs debug code when it has no parent module.
const pdfParse: (
  b: Buffer,
) => Promise<{ text: string }> = require('pdf-parse/lib/pdf-parse.js');
/* eslint-enable @typescript-eslint/no-require-imports, @typescript-eslint/no-unsafe-assignment */

@Injectable()
export class IntakeService {
  constructor(@Inject(APP_CONFIG) private readonly cfg: AppConfig) {}

  async parse(
    kind: 'resume' | 'job',
    file?: UploadedDoc,
    pastedText?: string,
  ): Promise<ParsedDoc> {
    const min = kind === 'resume' ? 80 : 40;
    let raw = '';
    let fileName: string | null = null;

    if (file) {
      fileName = file.originalname;
      raw = await this.extract(kind, file);
    } else if (pastedText?.trim()) {
      raw = pastedText;
    } else {
      throw new BadRequestException(
        `Provide a ${kind === 'resume' ? 'resume' : 'job description'} file or text.`,
      );
    }

    let text = normalizeText(raw);
    if (text.length < min) {
      throw new UnprocessableEntityException(
        file && /\.pdf$/i.test(fileName ?? '')
          ? `Could not read text from the ${kind} PDF. It may be a scanned image: export a text-based PDF or paste the text.`
          : `The ${kind} text is too short to analyse (min ${min} characters).`,
      );
    }
    const truncated = text.length > this.cfg.limits.maxChars;
    if (truncated) text = text.slice(0, this.cfg.limits.maxChars);
    return { fileName, text, truncated };
  }

  private async extract(kind: string, file: UploadedDoc): Promise<string> {
    const maxBytes = this.cfg.limits.maxFileMb * 1024 * 1024;
    if (file.size > maxBytes)
      throw new PayloadTooLargeException(
        `${kind} file exceeds ${this.cfg.limits.maxFileMb} MB.`,
      );
    const name = file.originalname.toLowerCase();
    const head = file.buffer.subarray(0, 5).toString('latin1');

    try {
      if (name.endsWith('.pdf')) {
        if (!head.startsWith('%PDF'))
          throw new BadRequestException(`The ${kind} file is not a valid PDF.`);
        if (file.buffer.includes('/Encrypt'))
          throw new UnprocessableEntityException(
            `The ${kind} PDF is password-protected.`,
          );
        return (await pdfParse(file.buffer)).text;
      }
      if (name.endsWith('.docx')) {
        if (!head.startsWith('PK'))
          throw new BadRequestException(
            `The ${kind} file is not a valid DOCX.`,
          );
        return (await mammoth.extractRawText({ buffer: file.buffer })).value;
      }
      if (
        name.endsWith('.txt') ||
        name.endsWith('.md') ||
        file.mimetype.startsWith('text/')
      ) {
        return file.buffer.toString('utf8');
      }
    } catch (e) {
      if (
        e instanceof BadRequestException ||
        e instanceof UnprocessableEntityException
      )
        throw e;
      throw new UnprocessableEntityException(
        `Could not read the ${kind} file. Try another export or paste the text.`,
      );
    }
    throw new BadRequestException(
      `Unsupported ${kind} file type. Use PDF, DOCX or TXT.`,
    );
  }
}
