import {
  CandidateProfile,
  JobProfile,
  Requirement,
  ScoreBreakdown,
  ScoreReport,
} from '../common/types';
import { clamp } from './text.util';

export const WEIGHTS: ScoreBreakdown = {
  semantic: 0.2,
  skills: 0.25,
  mustHave: 0.3,
  experience: 0.15,
  ats: 0.1,
};

/** Map raw cosine similarity onto 0-100. Embeddings and TF-IDF live on different scales. */
export function semanticScore(
  raw: number,
  method: 'embedding' | 'tfidf',
): number {
  const [lo, hi] = method === 'embedding' ? [0.5, 0.85] : [0.04, 0.4];
  return Math.round(clamp(((raw - lo) / (hi - lo)) * 100));
}

export function experienceScore(
  candidate: CandidateProfile,
  job: JobProfile,
): number {
  const have = candidate.totalYears;
  const need = job.yearsRequired;
  if (need === null) return have === null ? 60 : 80;
  if (have === null) return 45;
  return Math.round(clamp((have / need) * 100));
}

export function gradeFor(overall: number): ScoreReport['grade'] {
  return overall >= 85
    ? 'A+'
    : overall >= 72
      ? 'A'
      : overall >= 58
        ? 'B'
        : overall >= 42
          ? 'C'
          : 'D';
}

const VERDICTS: Record<ScoreReport['grade'], string> = {
  'A+': 'Excellent match: covers nearly everything the role asks for.',
  A: 'Strong match: a few gaps worth addressing before applying.',
  B: 'Reasonable match: tailor the resume to close the key gaps.',
  C: 'Partial match: several must-have requirements are missing.',
  D: 'Weak match: this role needs substantially different experience.',
};

export function computeScore(args: {
  requirements: Requirement[];
  candidate: CandidateProfile;
  job: JobProfile;
  atsScore: number;
  rawSimilarity: number;
  method: 'embedding' | 'tfidf';
}): ScoreReport {
  const { requirements: reqs } = args;
  const must = reqs.filter((r) => r.importance === 'must');
  const pct = (list: Requirement[]) =>
    list.length
      ? (list.filter((r) => r.present).length / list.length) * 100
      : 70;

  const weightedTotal = reqs.reduce(
    (s, r) => s + (r.importance === 'must' ? 2 : 1),
    0,
  );
  const weightedHit = reqs.reduce(
    (s, r) => s + (r.present ? (r.importance === 'must' ? 2 : 1) : 0),
    0,
  );

  const breakdown: ScoreBreakdown = {
    semantic: semanticScore(args.rawSimilarity, args.method),
    skills: Math.round(
      weightedTotal ? (weightedHit / weightedTotal) * 100 : 70,
    ),
    mustHave: Math.round(pct(must)),
    experience: experienceScore(args.candidate, args.job),
    ats: Math.round(args.atsScore),
  };

  let overall = (Object.keys(WEIGHTS) as (keyof ScoreBreakdown)[]).reduce(
    (s, k) => s + breakdown[k] * WEIGHTS[k],
    0,
  );
  // A resume missing most must-haves can't be a "good" match however well it is formatted.
  if (must.length >= 3 && breakdown.mustHave < 30)
    overall = Math.min(overall, 55);
  overall = Math.round(clamp(overall));

  const grade = gradeFor(overall);
  return {
    overall,
    grade,
    verdict: VERDICTS[grade],
    breakdown,
    weights: WEIGHTS,
    semanticMethod: args.method,
    rawSimilarity: Math.round(args.rawSimilarity * 1000) / 1000,
  };
}
