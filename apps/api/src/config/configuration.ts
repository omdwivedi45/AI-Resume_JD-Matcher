export interface AppConfig {
  port: number;
  corsOrigins: string[];
  gemini: {
    apiKey: string | null;
    models: string[];
    embeddingModel: string;
    timeoutMs: number;
  };
  limits: {
    maxFileMb: number;
    maxChars: number;
    throttlePerMinute: number;
  };
}

/** Models tried in order when the primary is overloaded, rate-limited or unavailable. */
export const FALLBACK_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.0-flash',
];

export default (): AppConfig => {
  const primary = process.env.GEMINI_MODEL?.trim();
  const extra = (process.env.GEMINI_FALLBACK_MODELS ?? '')
    .split(',')
    .map((m) => m.trim())
    .filter(Boolean);
  // Primary first, then user fallbacks, then built-ins. De-duplicated, order preserved.
  const models = [
    ...new Set(
      [primary, ...extra, ...FALLBACK_MODELS].filter((m): m is string => !!m),
    ),
  ];

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  return {
    port: parseInt(process.env.PORT ?? '4000', 10),
    corsOrigins: (process.env.CORS_ORIGINS ?? 'http://localhost:3000')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean),
    gemini: {
      apiKey: apiKey && !apiKey.startsWith('your_') ? apiKey : null,
      models,
      embeddingModel:
        process.env.GEMINI_EMBEDDING_MODEL?.trim() || 'gemini-embedding-001',
      timeoutMs: parseInt(process.env.GEMINI_TIMEOUT_MS ?? '45000', 10),
    },
    limits: {
      maxFileMb: parseInt(process.env.MAX_FILE_MB ?? '5', 10),
      maxChars: 14_000,
      throttlePerMinute: parseInt(process.env.THROTTLE_PER_MINUTE ?? '20', 10),
    },
  };
};
