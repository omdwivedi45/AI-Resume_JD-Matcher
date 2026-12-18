import { AtsCheck, AtsReport, KeywordStat, Requirement } from '../common/types';
import { countMentions } from './skills.util';
import { clamp, isStopWord, tokenize, wordCount } from './text.util';

const BULLET = /^\s*[-•*▪●◦‣·–]\s+/;

export const ACTION_VERBS = new Set(
  'led managed built developed designed implemented created delivered launched improved increased reduced optimized automated architected owned drove spearheaded established streamlined migrated integrated deployed engineered analyzed resolved mentored coached negotiated generated achieved scaled shipped maintained refactored collaborated coordinated executed initiated introduced transformed secured enabled trained supervised orchestrated pioneered revamped consolidated accelerated authored contributed produced operated planned researched evaluated tested validated monitored configured administered presented supported'.split(
    ' ',
  ),
);

const SECTION_PATTERNS: [string, RegExp][] = [
  [
    'Experience',
    /^(?:(?:work|professional|relevant)\s+)?(?:experience|employment(?: history)?|work history|career history)\b/i,
  ],
  ['Education', /^(?:education|academic|qualifications)\b/i],
  [
    'Skills',
    /^(?:(?:technical|key|core)\s+)?(?:skills|competencies|technologies|tech stack)\b/i,
  ],
  ['Summary', /^(?:professional\s+)?(?:summary|profile|objective|about me)\b/i],
  ['Projects', /^(?:projects|personal projects|selected projects)\b/i],
  ['Certifications', /^(?:certifications?|licenses?|courses)\b/i],
  ['Achievements', /^(?:achievements|awards|honou?rs|accomplishments)\b/i],
];

export function detectSections(text: string): string[] {
  const found = new Set<string>();
  for (const raw of text.split('\n')) {
    const l = raw
      .trim()
      .replace(/[:\-_=|•]+$/g, '')
      .trim();
    if (!l || l.length > 40) continue;
    for (const [name, re] of SECTION_PATTERNS) if (re.test(l)) found.add(name);
  }
  return [...found];
}

function bulletLines(text: string): { bullets: string[]; marked: boolean } {
  const marked = text
    .split('\n')
    .filter((l) => BULLET.test(l))
    .map((l) => l.replace(BULLET, '').trim());
  if (marked.length) return { bullets: marked, marked: true };
  // PDF extraction often drops bullet glyphs: fall back to sentence-like lines.
  const pseudo = text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => {
      const w = wordCount(l);
      return w >= 7 && w <= 40;
    });
  return { bullets: pseudo, marked: false };
}

export function jdKeywords(
  jobText: string,
  requirements: Requirement[],
  limit = 14,
): string[] {
  const out: string[] = requirements.map((r) => r.skill);
  const freq = new Map<string, number>();
  for (const t of tokenize(jobText))
    if (t.length > 3 && !isStopWord(t)) freq.set(t, (freq.get(t) ?? 0) + 1);
  const known = new Set(out.map((s) => s.toLowerCase()));
  for (const [t] of [...freq.entries()]
    .filter(([, n]) => n >= 3)
    .sort((a, b) => b[1] - a[1])) {
    if (out.length >= limit) break;
    if (!known.has(t)) out.push(t);
  }
  return out.slice(0, limit);
}

function countWord(text: string, term: string): number {
  const re = new RegExp(
    `(?<![a-z0-9])${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9])`,
    'gi',
  );
  return (text.match(re) ?? []).length;
}

export function analyzeAts(
  resumeText: string,
  jobText: string,
  requirements: Requirement[],
): AtsReport {
  const words = wordCount(resumeText);
  const sections = detectSections(resumeText);
  const { bullets, marked } = bulletLines(resumeText);
  const quantified = bullets.filter((b) => /\d|%|\$|€|£/.test(b)).length;
  const verbs = bullets.filter((b) =>
    ACTION_VERBS.has(
      b
        .split(/\s+/)[0]
        ?.toLowerCase()
        .replace(/[^a-z]/g, ''),
    ),
  ).length;
  const quantRatio = bullets.length ? quantified / bullets.length : 0;
  const verbRatio = bullets.length ? verbs / bullets.length : 0;

  const hasEmail = /[\w.+-]+@[\w-]+\.[\w.-]+/.test(resumeText);
  const hasPhone = /(?:\+?\d[\d\s().-]{8,}\d)/.test(resumeText);
  const hasLink =
    /(linkedin\.com|github\.com|gitlab\.com|portfolio|behance\.net|https?:\/\/)/i.test(
      resumeText,
    );
  const odd = (resumeText.match(/[│┃■□◆◇▪▫☐☑✓✔★☆►▶]/g) ?? []).length;

  const keywords: KeywordStat[] = jdKeywords(jobText, requirements).map(
    (term) => ({
      term,
      jdCount: Math.max(countMentions(jobText, term), countWord(jobText, term)),
      resumeCount: Math.max(
        countMentions(resumeText, term),
        countWord(resumeText, term),
      ),
    }),
  );
  const kwHit = keywords.length
    ? keywords.filter((k) => k.resumeCount > 0).length / keywords.length
    : 0;

  const grade = (v: number, pass: number, warn: number): AtsCheck['status'] =>
    v >= pass ? 'pass' : v >= warn ? 'warn' : 'fail';
  const checks: AtsCheck[] = [
    {
      id: 'contact',
      label: 'Contact details',
      status:
        hasEmail && hasPhone ? 'pass' : hasEmail || hasPhone ? 'warn' : 'fail',
      detail:
        hasEmail && hasPhone
          ? 'Email and phone found.'
          : `Missing ${[!hasEmail && 'email', !hasPhone && 'phone'].filter(Boolean).join(' and ')}. ATS and recruiters need both.`,
    },
    {
      id: 'sections',
      label: 'Standard sections',
      status: ['Experience', 'Education', 'Skills'].every((s) =>
        sections.includes(s),
      )
        ? 'pass'
        : sections.includes('Experience')
          ? 'warn'
          : 'fail',
      detail: sections.length
        ? `Found: ${sections.join(', ')}.`
        : 'No standard section headings detected; use plain headings like "Experience" and "Skills".',
    },
    {
      id: 'length',
      label: 'Length',
      status:
        words >= 300 && words <= 1000
          ? 'pass'
          : words >= 180 && words <= 1400
            ? 'warn'
            : 'fail',
      detail: `${words} words. Aim for roughly 300-1000 (1-2 pages).`,
    },
    {
      id: 'bullets',
      label: 'Bullet-point structure',
      status: marked ? (bullets.length >= 6 ? 'pass' : 'warn') : 'warn',
      detail: marked
        ? `${bullets.length} bullet points detected.`
        : 'No bullet markers detected after text extraction. Use simple bullets for achievements.',
    },
    {
      id: 'quantified',
      label: 'Quantified impact',
      status: grade(quantRatio, 0.3, 0.15),
      detail: `${quantified} of ${bullets.length} lines contain numbers/metrics (${Math.round(quantRatio * 100)}%). Target 30%+.`,
    },
    {
      id: 'verbs',
      label: 'Action verbs',
      status: grade(verbRatio, 0.5, 0.25),
      detail: `${Math.round(verbRatio * 100)}% of lines start with a strong action verb (led, built, reduced…).`,
    },
    {
      id: 'formatting',
      label: 'Parse-friendly formatting',
      status: odd === 0 ? 'pass' : odd < 8 ? 'warn' : 'fail',
      detail:
        odd === 0
          ? 'No tables/icons that confuse parsers detected.'
          : `${odd} decorative symbols found; these often break ATS parsing.`,
    },
    {
      id: 'links',
      label: 'Profile links',
      status: hasLink ? 'pass' : 'warn',
      detail: hasLink
        ? 'LinkedIn/GitHub/portfolio link found.'
        : 'Add a LinkedIn or portfolio link.',
    },
    {
      id: 'keywords',
      label: 'Job keyword coverage',
      status: grade(kwHit, 0.65, 0.4),
      detail: `${keywords.filter((k) => k.resumeCount > 0).length} of ${keywords.length} top job keywords appear in the resume.`,
    },
  ];

  const pts = { pass: 1, warn: 0.5, fail: 0 } as const;
  const weight: Record<string, number> = {
    keywords: 3,
    quantified: 1.5,
    sections: 1.5,
    contact: 1.5,
  };
  let got = 0;
  let max = 0;
  for (const c of checks) {
    const w = weight[c.id] ?? 1;
    got += pts[c.status] * w;
    max += w;
  }

  return {
    score: Math.round(clamp((got / max) * 100)),
    checks,
    keywords,
    stats: {
      wordCount: words,
      bulletCount: bullets.length,
      quantifiedBullets: quantified,
      actionVerbRatio: Math.round(verbRatio * 100) / 100,
      sectionsFound: sections,
    },
  };
}
