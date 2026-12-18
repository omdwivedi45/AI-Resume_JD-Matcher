import { randomUUID } from 'node:crypto';
import { Injectable, Logger } from '@nestjs/common';
import {
  AgentEvent,
  AgentId,
  AnalysisResult,
  CandidateProfile,
  CoachReport,
  CommitteeReport,
  Engine,
  JobProfile,
} from '../common/types';
import { GeminiService } from '../llm/gemini.service';
import {
  CoachSchema,
  COACH_SYSTEM,
  COMMITTEE_SYSTEM,
  CommitteeSchema,
  docBlock,
  PROFILER_SYSTEM,
  ProfilerSchema,
} from '../llm/agents';
import { analyzeAts } from './ats';
import {
  AnalysisFacts,
  decide,
  heuristicCoach,
  heuristicCommittee,
} from './fallback';
import {
  deriveRequirements,
  extraSkills,
  extractCandidate,
  extractJob,
  verifyRequirements,
} from './heuristics';
import { IntakeService, UploadedDoc } from './intake.service';
import { computeScore } from './scoring';
import {
  chunkWords,
  cosine,
  meanVector,
  normalizeForMatch,
  tfidfSimilarity,
  wordCount,
} from './text.util';

export interface AnalysisInput {
  resumeFile?: UploadedDoc;
  jobFile?: UploadedDoc;
  resumeText?: string;
  jobText?: string;
}

export type Emit = (e: AgentEvent) => void;

@Injectable()
export class PipelineService {
  private readonly log = new Logger(PipelineService.name);

  constructor(
    private readonly intake: IntakeService,
    private readonly gemini: GeminiService,
  ) {}

  async run(
    input: AnalysisInput,
    emit: Emit = () => undefined,
  ): Promise<AnalysisResult> {
    const started = Date.now();
    const warnings: string[] = [];
    let fallbacks = 0;
    let llmCalls = 0;
    let modelUsed: string | null = null;

    const timed = async <T>(
      agent: AgentId,
      start: string,
      fn: () => Promise<{ value: T; done: string; fallback?: string }>,
    ): Promise<T> => {
      const t0 = Date.now();
      emit({ type: 'agent', agent, status: 'running', message: start });
      try {
        const r = await fn();
        const ms = Date.now() - t0;
        if (r.fallback) {
          fallbacks++;
          warnings.push(r.fallback);
          emit({
            type: 'agent',
            agent,
            status: 'fallback',
            message: r.fallback,
            ms,
          });
        } else {
          emit({ type: 'agent', agent, status: 'done', message: r.done, ms });
        }
        return r.value;
      } catch (e) {
        emit({
          type: 'agent',
          agent,
          status: 'error',
          message: (e as Error).message,
          ms: Date.now() - t0,
        });
        throw e;
      }
    };

    // 1. Intake
    const { resume, job } = await timed(
      'intake',
      'Reading and validating documents…',
      async () => {
        const [resume, job] = await Promise.all([
          this.intake.parse('resume', input.resumeFile, input.resumeText),
          this.intake.parse('job', input.jobFile, input.jobText),
        ]);
        if (resume.truncated)
          warnings.push('Resume was very long and was truncated for analysis.');
        if (job.truncated)
          warnings.push(
            'Job description was very long and was truncated for analysis.',
          );
        return {
          value: { resume, job },
          done: `Parsed resume (${wordCount(resume.text)} words) and job (${wordCount(job.text)} words)`,
        };
      },
    );

    // Semantic similarity runs in parallel with the profiler.
    const semanticP = this.semantic(resume.text, job.text);

    // 2. Profiler (LLM with deterministic fallback + grounding verification)
    const base = {
      candidate: extractCandidate(resume.text),
      job: extractJob(job.text),
      requirements: deriveRequirements(job.text, resume.text),
    };
    const profile = await timed(
      'profiler',
      this.gemini.enabled
        ? 'Extracting profile and requirements with Gemini…'
        : 'Extracting profile and requirements…',
      async () => {
        if (!this.gemini.enabled)
          return {
            value: base,
            done: `${base.requirements.length} requirements extracted (deterministic)`,
          };
        try {
          llmCalls++;
          const { data, model } = await this.gemini.generateJson({
            label: 'profiler',
            system: PROFILER_SYSTEM,
            prompt: docBlock(resume.text, job.text),
            schema: ProfilerSchema,
          });
          modelUsed ??= model;
          const verified = verifyRequirements(data.requirements, resume.text);
          const downgraded = verified.filter((r) => r.downgraded).length;
          // Fill gaps the LLM left in profiles with deterministic values.
          const candidate: CandidateProfile = {
            ...data.candidate,
            name: data.candidate.name ?? base.candidate.name,
            totalYears: data.candidate.totalYears ?? base.candidate.totalYears,
            skills: data.candidate.skills.length
              ? data.candidate.skills
              : base.candidate.skills,
          };
          const jobProfile: JobProfile = {
            ...data.job,
            yearsRequired: data.job.yearsRequired ?? base.job.yearsRequired,
          };
          if (downgraded)
            warnings.push(
              `Grounding check overturned ${downgraded} unsupported AI claim(s) about the resume.`,
            );
          return {
            value: { candidate, job: jobProfile, requirements: verified },
            done: `${verified.length} requirements verified against the resume (${downgraded} AI claim(s) corrected) · ${model}`,
          };
        } catch (e) {
          this.log.warn(`profiler fell back: ${(e as Error).message}`);
          return {
            value: base,
            done: '',
            fallback:
              'Gemini unavailable for profiling; used the deterministic engine instead.',
          };
        }
      },
    );

    // 3. Matcher
    let atsReport: ReturnType<typeof analyzeAts> | null = null;
    const score = await timed(
      'matcher',
      'Scoring semantic and skill match…',
      async () => {
        const sem = await semanticP;
        const ats = analyzeAts(resume.text, job.text, profile.requirements);
        const score = computeScore({
          requirements: profile.requirements,
          candidate: profile.candidate,
          job: profile.job,
          atsScore: ats.score,
          rawSimilarity: sem.raw,
          method: sem.method,
        });
        atsReport = ats;
        return {
          value: score,
          done: `Overall ${score.overall}/100 (${score.grade}) via ${sem.method}`,
        };
      },
    );

    // 4. ATS (computed above alongside scoring; surfaced as its own agent step)
    const ats = await timed(
      'ats',
      'Checking ATS readiness and keywords…',
      () => {
        const report =
          atsReport ?? analyzeAts(resume.text, job.text, profile.requirements);
        return Promise.resolve({
          value: report,
          done: `ATS score ${report.score}/100`,
        });
      },
    );

    const facts: AnalysisFacts = {
      candidate: profile.candidate,
      job: profile.job,
      requirements: profile.requirements,
      score,
      ats,
      resumeText: resume.text,
    };

    // 5/6. Committee and coach in parallel
    const [committee, coach] = await Promise.all([
      timed<CommitteeReport>(
        'committee',
        'Convening the hiring committee…',
        async () => {
          if (!this.gemini.enabled)
            return {
              value: heuristicCommittee(facts),
              done: 'Committee decided (deterministic)',
            };
          try {
            llmCalls++;
            const { data, model } = await this.gemini.generateJson({
              label: 'committee',
              system: COMMITTEE_SYSTEM,
              prompt: `${docBlock(resume.text, job.text)}\n\nVERIFIED FACTS:\n${factsBlock(facts)}`,
              schema: CommitteeSchema,
            });
            modelUsed ??= model;
            const members = data.members.slice(0, 5).map((m) => ({
              ...m,
              praise: m.praise.slice(0, 3),
              concerns: m.concerns.slice(0, 3),
            }));
            const decision = decide(members);
            return {
              value: {
                members,
                decision,
                consensus:
                  data.consensus || heuristicCommittee(facts).consensus,
              },
              done: `Decision: ${decision} · ${model}`,
            };
          } catch (e) {
            this.log.warn(`committee fell back: ${(e as Error).message}`);
            return {
              value: heuristicCommittee(facts),
              done: '',
              fallback:
                'Gemini unavailable for the committee; used rule-based personas.',
            };
          }
        },
      ),
      timed<CoachReport>(
        'coach',
        'Writing your improvement plan…',
        async () => {
          const fallback = heuristicCoach(facts);
          if (!this.gemini.enabled)
            return { value: fallback, done: 'Plan ready (deterministic)' };
          try {
            llmCalls++;
            const { data, model } = await this.gemini.generateJson({
              label: 'coach',
              system: COACH_SYSTEM,
              prompt: `${docBlock(resume.text, job.text)}\n\nVERIFIED FACTS:\n${factsBlock(facts)}`,
              schema: CoachSchema,
            });
            modelUsed ??= model;
            // Grounding: drop rewrites whose "original" is not actually in the resume.
            const hay = normalizeForMatch(resume.text);
            const rewrites = data.bulletRewrites.filter(
              (b) =>
                b.original &&
                b.improved &&
                hay.includes(normalizeForMatch(b.original).slice(0, 60)),
            );
            const dropped = data.bulletRewrites.length - rewrites.length;
            if (dropped)
              warnings.push(
                `Dropped ${dropped} AI rewrite(s) that did not match real resume lines.`,
              );
            return {
              value: {
                ...data,
                summary: data.summary || fallback.summary,
                bulletRewrites: rewrites.slice(0, 4),
                gaps: data.gaps.length ? data.gaps : fallback.gaps,
                roadmap: data.roadmap.length ? data.roadmap : fallback.roadmap,
                tailoredSummary:
                  data.tailoredSummary || fallback.tailoredSummary,
              },
              done: `Plan ready · ${model}`,
            };
          } catch (e) {
            this.log.warn(`coach fell back: ${(e as Error).message}`);
            return {
              value: fallback,
              done: '',
              fallback:
                'Gemini unavailable for coaching; used rule-based guidance.',
            };
          }
        },
      ),
    ]);

    const engine: Engine =
      !this.gemini.enabled || llmCalls === 0
        ? 'heuristic'
        : fallbacks === 0
          ? 'gemini'
          : fallbacks >= llmCalls
            ? 'heuristic'
            : 'hybrid';
    if (!this.gemini.enabled)
      warnings.push(
        'No Gemini API key configured: results come from the deterministic engine.',
      );

    const result: AnalysisResult = {
      id: randomUUID(),
      createdAt: new Date().toISOString(),
      durationMs: Date.now() - started,
      engine,
      model: engine === 'heuristic' ? null : modelUsed,
      resume: {
        fileName: resume.fileName,
        wordCount: wordCount(resume.text),
        profile: profile.candidate,
      },
      job: {
        fileName: job.fileName,
        wordCount: wordCount(job.text),
        profile: profile.job,
      },
      requirements: profile.requirements,
      extraSkills: extraSkills(resume.text, profile.requirements),
      score,
      ats,
      committee,
      coach,
      warnings,
    };
    emit({ type: 'result', result });
    return result;
  }

  /** Embedding cosine when Gemini is available, otherwise TF-IDF cosine. */
  private async semantic(
    resume: string,
    job: string,
  ): Promise<{ raw: number; method: 'embedding' | 'tfidf' }> {
    if (this.gemini.enabled) {
      const rc = chunkWords(resume, 220).slice(0, 8);
      const jc = chunkWords(job, 220).slice(0, 8);
      const vecs = await this.gemini.embed([...rc, ...jc]);
      if (vecs) {
        const raw = cosine(
          meanVector(vecs.slice(0, rc.length)),
          meanVector(vecs.slice(rc.length)),
        );
        return { raw, method: 'embedding' };
      }
    }
    return { raw: tfidfSimilarity(resume, job), method: 'tfidf' };
  }
}

function factsBlock(f: AnalysisFacts): string {
  const req = f.requirements
    .map(
      (r) =>
        `- ${r.skill} [${r.importance}] ${r.present ? 'PRESENT' : 'MISSING'}`,
    )
    .join('\n');
  return `Overall score: ${f.score.overall}/100 (${f.score.grade}). Breakdown: ${JSON.stringify(f.score.breakdown)}.
ATS score: ${f.ats.score}/100. Candidate years: ${f.candidate.totalYears ?? 'unknown'}. Role wants: ${f.job.yearsRequired ?? 'unspecified'} years. Job: ${f.job.title ?? 'unknown'}.
Requirements:\n${req}`;
}
