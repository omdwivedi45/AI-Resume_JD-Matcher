/**
 * Public contracts shared by the API and the web client.
 * Mirrored to apps/web/src/lib/types.ts: run `npm run sync-types` in apps/web.
 */

export type Importance = 'must' | 'nice';
export type Engine = 'gemini' | 'hybrid' | 'heuristic';

export interface RoleEntry {
  title: string;
  company?: string;
  duration?: string;
}

export interface CandidateProfile {
  name: string | null;
  headline: string | null;
  totalYears: number | null;
  skills: string[];
  roles: RoleEntry[];
  education: string[];
  highlights: string[];
}

export interface JobProfile {
  title: string | null;
  company: string | null;
  seniority: string | null;
  yearsRequired: number | null;
  domain: string | null;
  responsibilities: string[];
}

export interface Requirement {
  skill: string;
  importance: Importance;
  present: boolean;
  evidence: string | null;
  /** true when the grounding verifier overturned an LLM "present" claim */
  downgraded?: boolean;
}

export interface ScoreBreakdown {
  semantic: number;
  skills: number;
  mustHave: number;
  experience: number;
  ats: number;
}

export interface ScoreReport {
  overall: number;
  grade: 'A+' | 'A' | 'B' | 'C' | 'D';
  verdict: string;
  breakdown: ScoreBreakdown;
  weights: ScoreBreakdown;
  semanticMethod: 'embedding' | 'tfidf';
  rawSimilarity: number;
}

export type CheckStatus = 'pass' | 'warn' | 'fail';

export interface AtsCheck {
  id: string;
  label: string;
  status: CheckStatus;
  detail: string;
}

export interface KeywordStat {
  term: string;
  jdCount: number;
  resumeCount: number;
}

export interface AtsReport {
  score: number;
  checks: AtsCheck[];
  keywords: KeywordStat[];
  stats: {
    wordCount: number;
    bulletCount: number;
    quantifiedBullets: number;
    actionVerbRatio: number;
    sectionsFound: string[];
  };
}

export type Vote = 'strong_yes' | 'yes' | 'maybe' | 'no';

export interface CommitteeMember {
  persona: string;
  focus: string;
  vote: Vote;
  confidence: number;
  rationale: string;
  praise: string[];
  concerns: string[];
}

export interface CommitteeReport {
  members: CommitteeMember[];
  decision: 'Advance to interview' | 'Hold / borderline' | 'Not a fit yet';
  consensus: string;
}

export interface BulletRewrite {
  original: string;
  improved: string;
  rationale: string;
}

export interface SkillGap {
  skill: string;
  why: string;
  howToClose: string;
}

export interface RoadmapStep {
  week: number;
  focus: string;
  actions: string[];
}

export interface CoachReport {
  summary: string;
  strengths: string[];
  gaps: SkillGap[];
  bulletRewrites: BulletRewrite[];
  suggestions: string[];
  roadmap: RoadmapStep[];
  tailoredSummary: string;
}

export interface AnalysisResult {
  id: string;
  createdAt: string;
  durationMs: number;
  engine: Engine;
  model: string | null;
  resume: {
    fileName: string | null;
    wordCount: number;
    profile: CandidateProfile;
  };
  job: { fileName: string | null; wordCount: number; profile: JobProfile };
  requirements: Requirement[];
  extraSkills: string[];
  score: ScoreReport;
  ats: AtsReport;
  committee: CommitteeReport;
  coach: CoachReport;
  warnings: string[];
}

export type AgentId =
  'intake' | 'profiler' | 'matcher' | 'ats' | 'committee' | 'coach';
export type AgentStatus = 'running' | 'done' | 'error' | 'fallback';

export type AgentEvent =
  | {
      type: 'agent';
      agent: AgentId;
      status: AgentStatus;
      message: string;
      ms?: number;
    }
  | { type: 'log'; agent: AgentId; message: string }
  | { type: 'result'; result: AnalysisResult }
  | { type: 'error'; message: string };
