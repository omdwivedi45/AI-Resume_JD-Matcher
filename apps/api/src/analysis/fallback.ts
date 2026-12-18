import {
  AtsReport,
  BulletRewrite,
  CandidateProfile,
  CoachReport,
  CommitteeMember,
  CommitteeReport,
  JobProfile,
  Requirement,
  ScoreReport,
  Vote,
} from '../common/types';
import { ACTION_VERBS } from './ats';
import { truncate } from './text.util';

const POINTS: Record<Vote, number> = { strong_yes: 3, yes: 2, maybe: 1, no: 0 };

export function voteFor(score: number): Vote {
  return score >= 80
    ? 'strong_yes'
    : score >= 62
      ? 'yes'
      : score >= 42
        ? 'maybe'
        : 'no';
}

/** Decision is always computed in code from the votes, never taken from an LLM. */
export function decide(
  members: CommitteeMember[],
): CommitteeReport['decision'] {
  if (!members.length) return 'Hold / borderline';
  const avg = members.reduce((s, m) => s + POINTS[m.vote], 0) / members.length;
  return avg >= 2.2
    ? 'Advance to interview'
    : avg >= 1.2
      ? 'Hold / borderline'
      : 'Not a fit yet';
}

export interface AnalysisFacts {
  candidate: CandidateProfile;
  job: JobProfile;
  requirements: Requirement[];
  score: ScoreReport;
  ats: AtsReport;
  resumeText: string;
}

export function heuristicCommittee(f: AnalysisFacts): CommitteeReport {
  const must = f.requirements.filter((r) => r.importance === 'must');
  const missingMust = must.filter((r) => !r.present).map((r) => r.skill);
  const hitMust = must.filter((r) => r.present).map((r) => r.skill);
  const quantChecks = f.ats.stats.quantifiedBullets;

  const mk = (
    persona: string,
    focus: string,
    score: number,
    praise: string[],
    concerns: string[],
    rationale: string,
  ): CommitteeMember => ({
    persona,
    focus,
    vote: voteFor(score),
    confidence:
      Math.round((0.55 + Math.min(0.35, Math.abs(score - 50) / 150)) * 100) /
      100,
    rationale,
    praise: praise.slice(0, 3),
    concerns: concerns.slice(0, 3),
  });

  const recruiter = mk(
    'Recruiter',
    'Keyword fit, clarity and ATS readability',
    (f.score.breakdown.ats + f.score.breakdown.skills) / 2,
    [
      f.ats.score >= 70 ? 'Resume is ATS-friendly.' : '',
      hitMust.length ? `Mentions ${hitMust.slice(0, 3).join(', ')}.` : '',
    ].filter(Boolean),
    f.ats.checks.filter((c) => c.status !== 'pass').map((c) => c.detail),
    `ATS readiness is ${f.ats.score}/100 and skill coverage is ${f.score.breakdown.skills}%.`,
  );
  const manager = mk(
    'Hiring Manager',
    'Must-have requirements and relevant experience',
    (f.score.breakdown.mustHave * 2 + f.score.breakdown.experience) / 3,
    [
      hitMust.length
        ? `Covers ${hitMust.length} of ${must.length} must-have skills.`
        : '',
      f.candidate.totalYears
        ? `About ${f.candidate.totalYears} years of experience.`
        : '',
    ].filter(Boolean),
    [
      missingMust.length
        ? `No evidence of: ${missingMust.slice(0, 4).join(', ')}.`
        : '',
      f.job.yearsRequired && (f.candidate.totalYears ?? 0) < f.job.yearsRequired
        ? `Role asks for ${f.job.yearsRequired}+ years.`
        : '',
    ].filter(Boolean),
    `${f.score.breakdown.mustHave}% of must-haves present; experience match ${f.score.breakdown.experience}%.`,
  );
  const lead = mk(
    'Tech Lead',
    'Depth of evidence and measurable impact',
    (f.score.breakdown.skills +
      f.score.breakdown.semantic +
      Math.min(100, quantChecks * 20)) /
      3,
    [
      quantChecks >= 3 ? `${quantChecks} achievements are quantified.` : '',
      f.requirements.some((r) => r.present && r.evidence)
        ? 'Skills are backed by concrete resume lines.'
        : '',
    ].filter(Boolean),
    [
      quantChecks < 3
        ? 'Few achievements carry numbers or measurable outcomes.'
        : '',
      f.score.breakdown.semantic < 50
        ? 'Overall content reads as only loosely related to the role.'
        : '',
    ].filter(Boolean),
    `Semantic alignment ${f.score.breakdown.semantic}% with ${quantChecks} quantified achievements.`,
  );

  const members = [recruiter, manager, lead];
  const decision = decide(members);
  return {
    members,
    decision,
    consensus:
      decision === 'Advance to interview'
        ? 'The panel agrees the profile is a credible fit; probe depth in the interview.'
        : decision === 'Hold / borderline'
          ? 'Mixed signals: the profile is promising but gaps need to be closed or explained.'
          : 'The panel does not see enough evidence for the core requirements yet.',
  };
}

const WEAK_START =
  /^(responsible for|worked on|helped|assisted|involved in|duties included|tasked with)\b/i;

function rewrite(line: string): BulletRewrite {
  const body = line
    .replace(WEAK_START, '')
    .trim()
    .replace(/^[a-z]/, (c) => c.toUpperCase());
  const first = body.split(/\s+/)[0]?.toLowerCase() ?? '';
  const startsStrong = ACTION_VERBS.has(first);
  const improved = `${startsStrong ? '' : 'Delivered: '}${truncate(body.replace(/\.$/, ''), 150)}, resulting in [add measurable outcome, e.g. % or time saved].`;
  return {
    original: line,
    improved,
    rationale:
      'Leads with the action and prompts for a metric. Replace the bracket with a real, verifiable number.',
  };
}

export function heuristicCoach(f: AnalysisFacts): CoachReport {
  const missing = f.requirements.filter((r) => !r.present);
  const ordered = [
    ...missing.filter((r) => r.importance === 'must'),
    ...missing.filter((r) => r.importance === 'nice'),
  ];
  const present = f.requirements.filter((r) => r.present);

  const gaps = ordered.slice(0, 6).map((r) => ({
    skill: r.skill,
    why:
      r.importance === 'must'
        ? 'Listed as a core requirement but not found in your resume.'
        : 'Mentioned as a preferred skill and not found in your resume.',
    howToClose: `If you have used ${r.skill}, add it with a concrete example under the relevant role. If not, build a small project that uses it and list it under Projects.`,
  }));

  const weak = f.resumeText
    .split('\n')
    .map((l) => l.replace(/^\s*[-•*▪●◦‣·–]\s+/, '').trim())
    .filter(
      (l) =>
        l.split(/\s+/).length >= 6 &&
        l.split(/\s+/).length <= 40 &&
        (WEAK_START.test(l) || !/\d/.test(l)),
    )
    .slice(0, 3);

  const suggestions = [
    ...f.ats.checks
      .filter((c) => c.status !== 'pass')
      .map((c) => `${c.label}: ${c.detail}`),
    ...(ordered[0]
      ? [
          `Mirror the job's wording for ${ordered
            .slice(0, 3)
            .map((r) => r.skill)
            .join(', ')} wherever it is truthful.`,
        ]
      : []),
  ].slice(0, 6);

  const roadmap = [] as CoachReport['roadmap'];
  for (let i = 0; i < Math.min(4, Math.ceil(gaps.length / 2)); i++) {
    const pair = gaps.slice(i * 2, i * 2 + 2);
    roadmap.push({
      week: i + 1,
      focus: pair.map((g) => g.skill).join(' + '),
      actions: pair.flatMap((g) => [
        `Learn the fundamentals of ${g.skill} through its official docs.`,
        `Apply ${g.skill} in a small project and add a resume bullet with the outcome.`,
      ]),
    });
  }
  if (roadmap.length)
    roadmap.push({
      week: roadmap.length + 1,
      focus: 'Polish and apply',
      actions: [
        'Rewrite the summary for this role.',
        'Add metrics to your top 5 bullets.',
        'Re-run this analysis and compare scores.',
      ],
    });

  const name = f.candidate.name ? '' : 'Professional';
  const top = present
    .slice(0, 4)
    .map((r) => r.skill)
    .join(', ');
  const years = f.candidate.totalYears
    ? ` with about ${f.candidate.totalYears} years of experience`
    : '';
  return {
    summary: `${f.score.verdict} Overall score ${f.score.overall}/100 (${f.score.grade}). ${
      gaps.length
        ? `Biggest gaps: ${gaps
            .slice(0, 3)
            .map((g) => g.skill)
            .join(', ')}.`
        : 'No major skill gaps found.'
    }`,
    strengths: present
      .slice(0, 5)
      .map(
        (r) =>
          `${r.skill}${r.evidence ? `: "${truncate(r.evidence, 90)}"` : ''}`,
      ),
    gaps,
    bulletRewrites: weak.map(rewrite),
    suggestions,
    roadmap,
    tailoredSummary:
      `${name}${f.job.title ? ` targeting ${f.job.title}` : ''}${years}${top ? `, skilled in ${top}` : ''}. [Add one sentence on your strongest relevant achievement.]`
        .replace(/^,\s*/, '')
        .replace(/^\s+/, ''),
  };
}
