import { analyzeAts, detectSections } from './ats';
import { decide, voteFor } from './fallback';
import {
  deriveRequirements,
  extractCandidate,
  extractJob,
  verifyRequirements,
  yearsFromRanges,
} from './heuristics';
import { computeScore, gradeFor, semanticScore } from './scoring';
import { countSkills, findEvidence, mentions } from './skills.util';
import { cosine, normalizeText, tfidfSimilarity } from './text.util';
import { JOB, PROMPT_INJECTION_RESUME, RESUME } from './__fixtures__/samples';

describe('text utils', () => {
  it('normalizes whitespace and control chars', () => {
    expect(normalizeText('a\r\n\r\n\r\n\r\nb\u0000  c')).toBe('a\n\nb c');
  });
  it('cosine of identical vectors is 1, orthogonal is 0', () => {
    expect(cosine([1, 2], [1, 2])).toBeCloseTo(1);
    expect(cosine([1, 0], [0, 1])).toBe(0);
  });
  it('tfidf: related docs score higher than unrelated', () => {
    const related = tfidfSimilarity(RESUME, JOB);
    const unrelated = tfidfSimilarity(PROMPT_INJECTION_RESUME, JOB);
    expect(related).toBeGreaterThan(unrelated);
  });
});

describe('skills', () => {
  it('detects symbol-heavy and ambiguous skills correctly', () => {
    const s = countSkills(
      'We use C++, C#, Node.js and Go. I will go home. Rust is great.',
    );
    expect(s.has('C++')).toBe(true);
    expect(s.has('C#')).toBe(true);
    expect(s.has('Node.js')).toBe(true);
    expect(s.has('Go')).toBe(true);
  });
  it('does not match lowercase "go" or "rust" as words', () => {
    const s = countSkills('let us go and see the rust on the car');
    expect(s.has('Go')).toBe(false);
  });
  it('mentions/evidence work for taxonomy and non-taxonomy skills', () => {
    expect(mentions(RESUME, 'Kubernetes')).toBe(true);
    expect(mentions(RESUME, 'Terraform')).toBe(false);
    expect(findEvidence(RESUME, 'Kubernetes')).toContain('Kubernetes');
    expect(
      mentions(
        'Experienced in payment reconciliation work',
        'payment reconciliation',
      ),
    ).toBe(true);
  });
});

describe('heuristic extraction', () => {
  const c = extractCandidate(normalizeText(RESUME));
  it('parses name, years, roles, education', () => {
    expect(c.name).toBe('Aarav Sharma');
    expect(c.totalYears).toBeGreaterThanOrEqual(8);
    expect(c.roles.length).toBeGreaterThanOrEqual(2);
    expect(c.roles[0].title).toContain('Senior Software Engineer');
    expect(c.education.join(' ')).toMatch(/B\.Tech/);
    expect(c.skills).toEqual(
      expect.arrayContaining(['TypeScript', 'PostgreSQL', 'Kubernetes']),
    );
  });
  it('merges overlapping year ranges', () => {
    expect(yearsFromRanges('2018 - 2020 and 2019 - 2021', 2026)).toBe(3);
    expect(yearsFromRanges('2020 - Present', 2026)).toBe(6);
    expect(yearsFromRanges('no dates')).toBeNull();
  });
  it('parses the job', () => {
    const j = extractJob(normalizeText(JOB));
    expect(j.title).toBe('Senior Backend Engineer');
    expect(j.seniority).toBe('senior');
    expect(j.yearsRequired).toBe(5);
    expect(j.responsibilities.length).toBeGreaterThan(0);
  });
  it('splits must vs nice and marks presence', () => {
    const reqs = deriveRequirements(normalizeText(JOB), normalizeText(RESUME));
    const by = Object.fromEntries(reqs.map((r) => [r.skill, r]));
    expect(by['Kafka'].importance).toBe('must');
    expect(by['Kafka'].present).toBe(false);
    expect(by['Kubernetes'].present).toBe(true);
    expect(by['Kubernetes'].evidence).toBeTruthy();
    expect(by['gRPC'].importance).toBe('nice');
    expect(by['Rust'].importance).toBe('nice');
    expect(reqs[0].importance).toBe('must');
  });
});

describe('grounding verifier', () => {
  it('overturns unsupported "present" claims and fixes false "absent" ones', () => {
    const out = verifyRequirements(
      [
        {
          skill: 'Terraform',
          importance: 'must',
          present: true,
          evidence: 'Wrote Terraform modules',
        },
        {
          skill: 'Kubernetes',
          importance: 'must',
          present: false,
          evidence: null,
        },
        {
          skill: 'kubernetes',
          importance: 'nice',
          present: true,
          evidence: null,
        },
      ],
      normalizeText(RESUME),
    );
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({
      skill: 'Terraform',
      present: false,
      downgraded: true,
      evidence: null,
    });
    expect(out[1]).toMatchObject({ skill: 'Kubernetes', present: true });
    expect(out[1].evidence).toContain('Kubernetes');
  });
  it('prompt-injected resume cannot be rescued by claims', () => {
    const out = verifyRequirements(
      [
        {
          skill: 'PostgreSQL',
          importance: 'must',
          present: true,
          evidence: 'x',
        },
      ],
      PROMPT_INJECTION_RESUME,
    );
    expect(out[0].present).toBe(false);
  });
});

describe('ATS', () => {
  it('scores a decent resume well and flags gaps', () => {
    const r = normalizeText(RESUME);
    const reqs = deriveRequirements(normalizeText(JOB), r);
    const ats = analyzeAts(r, normalizeText(JOB), reqs);
    expect(ats.score).toBeGreaterThan(55);
    expect(ats.checks.find((c) => c.id === 'contact')?.status).toBe('pass');
    expect(ats.stats.sectionsFound).toEqual(
      expect.arrayContaining(['Experience', 'Education', 'Skills']),
    );
    expect(
      ats.keywords.some((k) => k.term === 'Kafka' && k.resumeCount === 0),
    ).toBe(true);
  });
  it('fails an empty-ish resume', () => {
    const ats = analyzeAts('hello world', 'job', []);
    expect(ats.score).toBeLessThan(50);
    expect(detectSections('hello')).toEqual([]);
  });
});

describe('scoring', () => {
  const run = (resume: string) => {
    const r = normalizeText(resume);
    const j = normalizeText(JOB);
    const requirements = deriveRequirements(j, r);
    const ats = analyzeAts(r, j, requirements);
    return computeScore({
      requirements,
      candidate: extractCandidate(r),
      job: extractJob(j),
      atsScore: ats.score,
      rawSimilarity: tfidfSimilarity(r, j),
      method: 'tfidf',
    });
  };
  it('good resume outscores a poor one and weights sum to 1', () => {
    const good = run(RESUME);
    const bad = run(PROMPT_INJECTION_RESUME);
    expect(good.overall).toBeGreaterThan(bad.overall + 20);
    expect(bad.overall).toBeLessThanOrEqual(55);
    const w = Object.values(good.weights).reduce((a, b) => a + b, 0);
    expect(w).toBeCloseTo(1);
    expect(good.overall).toBeGreaterThanOrEqual(0);
    expect(good.overall).toBeLessThanOrEqual(100);
  });
  it('maps grades and similarity ranges', () => {
    expect(gradeFor(90)).toBe('A+');
    expect(gradeFor(30)).toBe('D');
    expect(semanticScore(0.85, 'embedding')).toBe(100);
    expect(semanticScore(0.1, 'embedding')).toBe(0);
  });
});

describe('committee decision', () => {
  const m = (vote: 'strong_yes' | 'yes' | 'maybe' | 'no') => ({
    persona: 'p',
    focus: 'f',
    vote,
    confidence: 1,
    rationale: '',
    praise: [],
    concerns: [],
  });
  it('is computed from votes', () => {
    expect(decide([m('strong_yes'), m('yes'), m('yes')])).toBe(
      'Advance to interview',
    );
    expect(decide([m('yes'), m('maybe'), m('maybe')])).toBe(
      'Hold / borderline',
    );
    expect(decide([m('no'), m('no'), m('maybe')])).toBe('Not a fit yet');
    expect(voteFor(90)).toBe('strong_yes');
  });
});
