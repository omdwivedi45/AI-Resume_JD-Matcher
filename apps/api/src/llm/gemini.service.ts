import { Inject, Injectable, Logger } from '@nestjs/common';
import { GoogleGenAI } from '@google/genai';
import { ZodType, ZodTypeDef } from 'zod';
import { APP_CONFIG } from '../config/config.constants';
import type { AppConfig } from '../config/configuration';

export class LlmError extends Error {
  constructor(
    message: string,
    readonly retryable = false,
  ) {
    super(message);
  }
}

const RETRYABLE =
  /overload|unavailable|high demand|quota|rate|exhaust|timeout|timed out|not found|deadline|internal|try again|fetch failed|econn|enotfound/i;

function isRetryable(err: unknown): boolean {
  const e = err as { status?: number; code?: number; message?: string };
  const status = e?.status ?? e?.code;
  if (typeof status === 'number')
    return [404, 408, 429, 500, 502, 503, 504].includes(status);
  return RETRYABLE.test(e?.message ?? '');
}

function stripFences(s: string): string {
  const t = s.trim();
  const m = t.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return (m ? m[1] : t).trim();
}

function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: NodeJS.Timeout;
  const t = new Promise<never>((_, rej) => {
    timer = setTimeout(
      () => rej(new LlmError(`${label} timed out after ${ms}ms`, true)),
      ms,
    );
  });
  return Promise.race([p, t]).finally(() => clearTimeout(timer));
}

@Injectable()
export class GeminiService {
  private readonly log = new Logger(GeminiService.name);
  private readonly ai: GoogleGenAI | null;

  constructor(@Inject(APP_CONFIG) private readonly cfg: AppConfig) {
    this.ai = cfg.gemini.apiKey
      ? new GoogleGenAI({ apiKey: cfg.gemini.apiKey })
      : null;
    if (!this.ai)
      this.log.warn(
        'GEMINI_API_KEY not set: running in deterministic (heuristic) mode.',
      );
  }

  get enabled(): boolean {
    return this.ai !== null;
  }

  get models(): string[] {
    return this.cfg.gemini.models;
  }

  /**
   * JSON generation with automatic multi-model fallback. A model is skipped on
   * overload/rate-limit/unavailable errors; malformed JSON gets one repair retry per model.
   */
  async generateJson<T>(opts: {
    system: string;
    prompt: string;
    schema: ZodType<T, ZodTypeDef, unknown>;
    label: string;
  }): Promise<{ data: T; model: string }> {
    if (!this.ai) throw new LlmError('Gemini is not configured');
    const errors: string[] = [];
    for (const model of this.cfg.gemini.models) {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const res = await withTimeout(
            this.ai.models.generateContent({
              model,
              contents:
                attempt === 0
                  ? opts.prompt
                  : `${opts.prompt}\n\nYour previous reply was not valid JSON for the schema. Reply with ONLY the JSON object.`,
              config: {
                systemInstruction: opts.system,
                temperature: 0.2,
                responseMimeType: 'application/json',
              },
            }),
            this.cfg.gemini.timeoutMs,
            `${opts.label}@${model}`,
          );
          const raw = res.text ?? '';
          const parsed = opts.schema.safeParse(JSON.parse(stripFences(raw)));
          if (parsed.success) return { data: parsed.data, model };
          errors.push(`${model}: schema mismatch`);
          this.log.warn(
            `${opts.label}: ${model} returned off-schema JSON (attempt ${attempt + 1})`,
          );
        } catch (err) {
          if (err instanceof SyntaxError) {
            errors.push(`${model}: invalid JSON`);
            continue; // repair retry
          }
          const msg = (err as Error).message ?? String(err);
          errors.push(`${model}: ${msg.slice(0, 120)}`);
          if (isRetryable(err)) {
            this.log.warn(
              `${opts.label}: ${model} unavailable (${msg.slice(0, 80)}), trying next model`,
            );
            break; // next model
          }
          throw new LlmError(`Gemini request failed: ${msg.slice(0, 200)}`);
        }
      }
    }
    throw new LlmError(`All Gemini models failed (${errors.join('; ')})`, true);
  }

  /** Embeddings with model-independent failure handling. Returns null when unavailable. */
  async embed(texts: string[]): Promise<number[][] | null> {
    if (!this.ai || !texts.length) return null;
    try {
      const res = await withTimeout(
        this.ai.models.embedContent({
          model: this.cfg.gemini.embeddingModel,
          contents: texts,
          config: { taskType: 'SEMANTIC_SIMILARITY' },
        }),
        this.cfg.gemini.timeoutMs,
        'embed',
      );
      const vectors = (res.embeddings ?? []).map((e) => e.values ?? []);
      return vectors.length === texts.length && vectors.every((v) => v.length)
        ? vectors
        : null;
    } catch (err) {
      this.log.warn(
        `Embedding failed, falling back to TF-IDF: ${(err as Error).message?.slice(0, 120)}`,
      );
      return null;
    }
  }
}
