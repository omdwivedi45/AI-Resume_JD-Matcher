import {
  CandidateProfile,
  JobProfile,
  Requirement,
  RoleEntry,
} from '../common/types';
import {
  categoryOf,
  countSkills,
  extractSkills,
  findEvidence,
  mentions,
} from './skills.util';
import { truncate } from './text.util';

const DATE_RANGE =
  /((?:19|20)\d{2})\s*(?:[-–—]|to)\s*((?:19|20)\d{2}|present|current|now|till date|ongoing)/gi;
const EDU =
  /\b(bachelor|master|b\.?\s?tech|m\.?\s?tech|b\.?\s?sc|m\.?\s?sc|b\.?\s?e\b|m\.?\s?e\b|mba|ph\.?d|diploma|degree|university|college|institute|school of)\b/i;
const BULLET = /^\s*[-•*▪●◦‣·–]\s+/;
const HEADER_WORDS =
  /^(resume|curriculum vitae|cv|profile|summary|contact|experience|education|skills)$/i;

function lines(text: string): string[] {
  return text.split('\n').map((l) => l.trim());
}

export function yearsFromRanges(
  text: string,
  nowYear = new Date().getFullYear(),
): number | null {
  const spans: [number, number][] = [];
  for (const m of text.matchAll(DATE_RANGE)) {
    const start = parseInt(m[1], 10);
    const end = /^\d/.test(m[2]) ? parseInt(m[2], 10) : nowYear;
    if (end >= start && end - start <= 45) spans.push([start, end]);
  }
  if (!spans.length) return null;
  spans.sort((a, b) => a[0] - b[0]);
  let total = 0;
  let [cs, ce] = spans[0];
  for (const [s, e] of spans.slice(1)) {
    if (s <= ce) ce = Math.max(ce, e);
    else {
      total += ce - cs;
      [cs, ce] = [s, e];
    }
  }
  total += ce - cs;
  return total > 0 ? total : null;
}

function statedYears(text: string): number | null {
  let best: number | null = null;
  for (const m of text.matchAll(
    /(\d{1,2})\s*\+?\s*years?(?:\s+of)?(?:\s+\w+){0,3}?\s+experience/gi,
  )) {
    const n = parseInt(m[1], 10);
    if (n <= 45 && (best === null || n > best)) best = n;
  }
  return best;
}

function parseRoles(all: string[]): RoleEntry[] {
  const roles: RoleEntry[] = [];
  for (let i = 0; i < all.length && roles.length < 6; i++) {
    const line = all[i];
    if (!line || line.length > 160 || BULLET.test(line) || EDU.test(line))
      continue;
    DATE_RANGE.lastIndex = 0;
    const m = DATE_RANGE.exec(line);
    if (!m) continue;
    let head = line
      .replace(m[0], '')
      .replace(
        /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s*,?/gi,
        '',
      );
    head = head
      .replace(/[|•·,–—-]+\s*$/g, '')
      .replace(/^\s*[|•·,–—-]+/g, '')
      .replace(/[()]/g, ' ')
      .trim();
    if (head.length < 3) head = (all[i - 1] ?? '').trim();
    if (head.length < 3 || head.length > 120) continue;
    const at = head.split(/\s+(?:at|@)\s+|\s+[|–—]\s+|,\s+(?=[A-Z])/);
    roles.push({
      title: at[0].trim(),
      ...(at[1] ? { company: at[1].trim() } : {}),
      duration: m[0],
    });
  }
  return roles;
}

export function extractCandidate(text: string): CandidateProfile {
  const all = lines(text);
  const nonEmpty = all.filter(Boolean);

  const nameLine = nonEmpty
    .slice(0, 3)
    .find(
      (l) =>
        /^[\p{L}][\p{L}.'’ -]{1,40}$/u.test(l) &&
        l.split(/\s+/).length <= 5 &&
        !HEADER_WORDS.test(l),
    );
  let headline: string | null = null;
  if (nameLine) {
    const next = nonEmpty[nonEmpty.indexOf(nameLine) + 1];
    if (
      next &&
      next.length <= 100 &&
      !/[@\d]{4,}/.test(next) &&
      !HEADER_WORDS.test(next) &&
      next.split(/\s+/).length <= 14
    ) {
      headline = next;
    }
  }

  const years = yearsFromRanges(text) ?? statedYears(text);
  const education = nonEmpty
    .filter((l) => EDU.test(l) && l.length <= 140)
    .slice(0, 4);
  const highlights = nonEmpty
    .filter((l) => BULLET.test(l) && /\d/.test(l))
    .map((l) => truncate(l.replace(BULLET, ''), 180))
    .slice(0, 5);

  return {
    name: nameLine ?? null,
    headline,
    totalYears: years,
    skills: extractSkills(text),
    roles: parseRoles(all),
    education,
    highlights,
  };
}

const SENIORITY =
  /\b(intern|junior|entry[- ]level|associate|mid[- ]level|senior|sr\.?|lead|staff|principal|manager|director|head of|vp)\b/i;

export function extractJob(text: string): JobProfile {
  const all = lines(text);
  const nonEmpty = all.filter(Boolean);
  const labelled = text.match(
    /^\s*(?:job\s*title|position|role)\s*[:-]\s*(.+)$/im,
  );
  const first = nonEmpty.find(
    (l) => l.split(/\s+/).length <= 12 && !/[.!?]$/.test(l),
  );
  const title = (labelled?.[1] ?? first ?? null)?.trim() ?? null;
  const company =
    text.match(/^\s*company\s*[:-]\s*(.+)$/im)?.[1]?.trim() ?? null;

  const seniority =
    (title && SENIORITY.exec(title)?.[1]) ||
    SENIORITY.exec(text.slice(0, 600))?.[1] ||
    null;

  const ym = text.match(
    /(\d{1,2})\s*(?:\+|-\s*\d{1,2}|to\s*\d{1,2})?\s*\+?\s*years?/i,
  );
  const yearsRequired =
    ym && parseInt(ym[1], 10) <= 25 ? parseInt(ym[1], 10) : null;

  const cats = new Map<string, number>();
  for (const [skill, n] of countSkills(text)) {
    const c = categoryOf(skill);
    if (c && c !== 'Soft Skills') cats.set(c, (cats.get(c) ?? 0) + n);
  }
  const domain =
    [...cats.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

  // Responsibilities: bullets under a responsibilities-like header, else first bullets.
  const responsibilities: string[] = [];
  let inResp = false;
  for (const l of all) {
    if (
      /responsibilit|what you.ll do|the role|duties|day[- ]to[- ]day/i.test(
        l,
      ) &&
      l.length < 70
    ) {
      inResp = true;
      continue;
    }
    if (inResp && l.length < 60 && /[:]$/.test(l)) inResp = false;
    if (inResp && BULLET.test(l))
      responsibilities.push(truncate(l.replace(BULLET, ''), 160));
  }
  if (!responsibilities.length) {
    for (const l of all)
      if (BULLET.test(l) && responsibilities.length < 6)
        responsibilities.push(truncate(l.replace(BULLET, ''), 160));
  }

  return {
    title,
    company,
    seniority: seniority ? seniority.toLowerCase() : null,
    yearsRequired,
    domain,
    responsibilities: responsibilities.slice(0, 6),
  };
}

const NICE_LINE =
  /(nice[- ]to[- ]have|preferred|bonus|a plus|is a plus|desirable|good to have|advantageous)/i;
const MUST_HEADER =
  /(requirements?|qualifications?|must[- ]have|required|what you.ll need|looking for|you have|you bring|skills)/i;
const NEUTRAL_HEADER =
  /(responsibilit|what you.ll do|the role|duties|about (the|us)|benefits|we offer|perks)/i;

/** Derive requirements (must vs nice) from a JD and mark presence in the resume. */
export function deriveRequirements(
  jobText: string,
  resumeText: string,
  limit = 25,
): Requirement[] {
  type Mode = 'must' | 'nice' | 'neutral';
  let mode: Mode = 'neutral';
  const importance = new Map<string, 'must' | 'nice'>();
  const mark = (skill: string, imp: 'must' | 'nice') => {
    // "must" wins over "nice" if a skill appears in both
    if (imp === 'must' || !importance.has(skill)) importance.set(skill, imp);
  };
  const jdCounts = countSkills(jobText);

  for (const raw of jobText.split('\n')) {
    const l = raw.trim();
    if (!l) continue;
    const isHeader =
      l.length <= 70 &&
      !BULLET.test(l) &&
      (/:$/.test(l) || l === l.toUpperCase() || l.split(/\s+/).length <= 5);
    if (isHeader) {
      if (NICE_LINE.test(l)) mode = 'nice';
      else if (NEUTRAL_HEADER.test(l)) mode = 'neutral';
      else if (MUST_HEADER.test(l)) mode = 'must';
      continue;
    }
    const lineMode: Mode = NICE_LINE.test(l) ? 'nice' : mode;
    for (const skill of extractSkills(l)) {
      if (lineMode === 'nice') mark(skill, 'nice');
      else if (lineMode === 'must') mark(skill, 'must');
      else mark(skill, (jdCounts.get(skill) ?? 0) >= 2 ? 'must' : 'nice');
    }
  }

  const reqs: Requirement[] = [...importance.entries()].map(([skill, imp]) => {
    const evidence = findEvidence(resumeText, skill);
    return { skill, importance: imp, present: evidence !== null, evidence };
  });
  reqs.sort(
    (a, b) =>
      Number(b.importance === 'must') - Number(a.importance === 'must') ||
      (jdCounts.get(b.skill) ?? 0) - (jdCounts.get(a.skill) ?? 0),
  );
  return reqs.slice(0, limit);
}

/**
 * Grounding verifier: never trust an LLM claim the resume text can't back up.
 * - claimed present but skill not mentioned  -> downgraded to absent
 * - claimed absent but skill is mentioned    -> corrected to present
 * - evidence that isn't in the resume        -> replaced with real evidence
 */
export function verifyRequirements(
  reqs: Requirement[],
  resumeText: string,
): Requirement[] {
  const seen = new Set<string>();
  const out: Requirement[] = [];
  for (const r of reqs) {
    const skill = r.skill.trim();
    const key = skill.toLowerCase();
    if (!skill || seen.has(key)) continue;
    seen.add(key);
    const real = mentions(resumeText, skill);
    if (r.present && !real) {
      out.push({
        skill,
        importance: r.importance,
        present: false,
        evidence: null,
        downgraded: true,
      });
    } else if (real) {
      const evidenceOk =
        r.evidence &&
        resumeText
          .toLowerCase()
          .includes(r.evidence.toLowerCase().replace(/…/g, '').slice(0, 40));
      out.push({
        skill,
        importance: r.importance,
        present: true,
        evidence: evidenceOk ? r.evidence : findEvidence(resumeText, skill),
      });
    } else {
      out.push({
        skill,
        importance: r.importance,
        present: false,
        evidence: null,
      });
    }
  }
  return out;
}

export function extraSkills(
  resumeText: string,
  reqs: Requirement[],
  limit = 12,
): string[] {
  const wanted = new Set(reqs.map((r) => r.skill.toLowerCase()));
  return [...countSkills(resumeText).entries()]
    .filter(
      ([s]) => !wanted.has(s.toLowerCase()) && categoryOf(s) !== 'Soft Skills',
    )
    .sort((a, b) => b[1] - a[1])
    .map(([s]) => s)
    .slice(0, limit);
}
