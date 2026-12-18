const STOP = new Set(
  (
    'a about above after again all also am an and any are as at be because been before being below between both but by can could did do does doing down during each few for from further had has have having he her here hers him his how i if in into is it its just me more most my no nor not now of off on once only or other our out over own same she should so some such than that the their them then there these they this those through to too under until up us very was we were what when where which while who whom why will with would you your ' +
    'work working role team company ability strong including etc job candidate looking join using use used new'
  ).split(' '),
);

/** Normalise raw extracted text: unify newlines, strip control chars, collapse blank runs. */
export function normalizeText(raw: string): string {
  return (
    raw
      .replace(/\r\n?/g, '\n')
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ')
      .replace(/\u00a0/g, ' ')
      .replace(/[ \t]+/g, ' ')
      .replace(/ ?\n ?/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
  );
}

export function wordCount(text: string): number {
  const m = text.match(/\S+/g);
  return m ? m.length : 0;
}

export function tokenize(text: string): string[] {
  return (
    text.toLowerCase().match(/[a-z][a-z0-9+#.]*[a-z0-9+#]|[a-z]/g) ?? []
  ).filter((t) => t.length > 1 && !STOP.has(t));
}

export function isStopWord(t: string): boolean {
  return STOP.has(t);
}

/** Split into ~size-word chunks (used for embeddings, which read limited context). */
export function chunkWords(text: string, size = 180): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  for (let i = 0; i < words.length; i += size)
    out.push(words.slice(i, i + size).join(' '));
  return out;
}

export function cosine(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / (Math.sqrt(na) * Math.sqrt(nb)) : 0;
}

export function meanVector(vectors: number[][]): number[] {
  if (!vectors.length) return [];
  const out = new Array<number>(vectors[0].length).fill(0);
  for (const v of vectors)
    for (let i = 0; i < out.length; i++) out[i] += v[i] ?? 0;
  return out.map((x) => x / vectors.length);
}

function termCounts(tokens: string[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const t of tokens) m.set(t, (m.get(t) ?? 0) + 1);
  for (let i = 0; i < tokens.length - 1; i++) {
    const bg = `${tokens[i]} ${tokens[i + 1]}`;
    m.set(bg, (m.get(bg) ?? 0) + 1);
  }
  return m;
}

/**
 * Offline semantic proxy: cosine over sublinear-TF * smoothed-IDF vectors of
 * unigrams + bigrams. IDF is estimated over paragraph-sized chunks of both docs.
 */
export function tfidfSimilarity(a: string, b: string): number {
  const ta = tokenize(a);
  const tb = tokenize(b);
  if (!ta.length || !tb.length) return 0;
  const ca = termCounts(ta);
  const cb = termCounts(tb);

  const df = new Map<string, number>();
  const chunks = [...chunkWords(a, 80), ...chunkWords(b, 80)];
  for (const c of chunks) {
    for (const term of new Set(termCounts(tokenize(c)).keys()))
      df.set(term, (df.get(term) ?? 0) + 1);
  }
  const N = chunks.length;
  const weight = (term: string, tf: number) =>
    (1 + Math.log(tf)) * (Math.log((N + 1) / ((df.get(term) ?? 0) + 1)) + 1);

  let dot = 0;
  let na = 0;
  let nb = 0;
  for (const [t, tf] of ca) {
    const w = weight(t, tf);
    na += w * w;
    const other = cb.get(t);
    if (other) dot += w * weight(t, other);
  }
  for (const [t, tf] of cb) {
    const w = weight(t, tf);
    nb += w * w;
  }
  return na && nb ? dot / (Math.sqrt(na) * Math.sqrt(nb)) : 0;
}

export function clamp(n: number, lo = 0, hi = 100): number {
  return Math.max(lo, Math.min(hi, n));
}

export function truncate(s: string, max: number): string {
  return s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`;
}

export function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}

export function normalizeForMatch(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9+#]+/g, ' ')
    .trim();
}
