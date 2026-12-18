import { SKILLS, SKILL_INDEX, SkillEntry } from '../knowledge/skills.taxonomy';
import { escapeRegex, normalizeForMatch, truncate } from './text.util';

interface Hit {
  count: number;
  firstIndex: number;
}

function hitsFor(entry: SkillEntry, text: string, lower: string): Hit {
  let count = 0;
  let firstIndex = -1;
  const scan = (re: RegExp | null, haystack: string) => {
    if (!re) return;
    for (const m of haystack.matchAll(re)) {
      count++;
      if (firstIndex === -1 || (m.index ?? 0) < firstIndex)
        firstIndex = m.index ?? 0;
    }
  };
  scan(entry.loose, lower);
  scan(entry.strict, text);
  return { count, firstIndex };
}

/** Taxonomy skills found in text, with mention counts. */
export function countSkills(text: string): Map<string, number> {
  const lower = text.toLowerCase();
  const out = new Map<string, number>();
  for (const entry of SKILLS) {
    const { count } = hitsFor(entry, text, lower);
    if (count > 0) out.set(entry.canonical, count);
  }
  return out;
}

export function extractSkills(text: string): string[] {
  return [...countSkills(text).keys()];
}

function phraseRegex(skill: string): RegExp {
  return new RegExp(
    `(?<![a-z0-9+#])${escapeRegex(normalizeForMatch(skill)).replace(/\\ /g, ' ')}(?![a-z0-9+#])`,
    'g',
  );
}

/** Index of first mention of a skill (taxonomy-aware, falls back to phrase match). */
function firstMention(
  text: string,
  skill: string,
): { index: number; count: number } | null {
  const entry = SKILL_INDEX.get(skill.toLowerCase());
  if (entry) {
    const { count, firstIndex } = hitsFor(entry, text, text.toLowerCase());
    return count ? { index: firstIndex, count } : null;
  }
  const norm = normalizeForMatch(text);
  const phrase = normalizeForMatch(skill);
  if (!phrase) return null;
  const matches = [...norm.matchAll(phraseRegex(skill))];
  if (!matches.length) return null;
  // Index is into the normalised text; map back approximately by searching the raw text.
  const raw = text.toLowerCase().indexOf(phrase.split(' ')[0]);
  return { index: Math.max(0, raw), count: matches.length };
}

export function mentions(text: string, skill: string): boolean {
  return firstMention(text, skill) !== null;
}

export function countMentions(text: string, skill: string): number {
  return firstMention(text, skill)?.count ?? 0;
}

/** The line (or window) of text where a skill first appears. Null if absent. */
export function findEvidence(
  text: string,
  skill: string,
  max = 170,
): string | null {
  const hit = firstMention(text, skill);
  if (!hit) return null;
  const start = text.lastIndexOf('\n', hit.index) + 1;
  let end = text.indexOf('\n', hit.index);
  if (end === -1) end = text.length;
  let line = text.slice(start, end).trim();
  if (line.length > max) {
    const rel = hit.index - start;
    const from = Math.max(0, rel - Math.floor(max / 2));
    line = (from > 0 ? '…' : '') + line.slice(from, from + max).trim();
  }
  return truncate(line.replace(/^[-•*▪●◦‣·–]\s*/, ''), max + 2) || null;
}

export function categoryOf(skill: string): string | null {
  return SKILL_INDEX.get(skill.toLowerCase())?.category ?? null;
}
