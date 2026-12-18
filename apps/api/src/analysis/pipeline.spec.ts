import {
  BadRequestException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { AgentEvent } from '../common/types';
import configuration from '../config/configuration';
import { GeminiService, LlmError } from '../llm/gemini.service';
import { IntakeService } from './intake.service';
import { PipelineService } from './pipeline.service';
import { JOB, RESUME } from './__fixtures__/samples';

const cfg = configuration();
const intake = new IntakeService(cfg);
const offline = new GeminiService({
  ...cfg,
  gemini: { ...cfg.gemini, apiKey: null },
});

describe('PipelineService (deterministic mode)', () => {
  const pipeline = new PipelineService(intake, offline);

  it('runs end-to-end and streams every agent in order', async () => {
    const events: AgentEvent[] = [];
    const result = await pipeline.run(
      { resumeText: RESUME, jobText: JOB },
      (e) => events.push(e),
    );
    expect(result.engine).toBe('heuristic');
    expect(result.model).toBeNull();
    expect(result.score.semanticMethod).toBe('tfidf');
    expect(result.requirements.length).toBeGreaterThan(3);
    expect(result.committee.members).toHaveLength(3);
    expect(result.coach.gaps.map((g) => g.skill)).toEqual(
      expect.arrayContaining(['Kafka', 'Terraform']),
    );
    expect(result.warnings.join(' ')).toMatch(/No Gemini API key/);

    const done = events
      .filter((e) => e.type === 'agent' && e.status === 'done')
      .map((e) => (e as { agent: string }).agent);
    expect(done).toEqual(
      expect.arrayContaining([
        'intake',
        'profiler',
        'matcher',
        'ats',
        'committee',
        'coach',
      ]),
    );
    expect(events[events.length - 1].type).toBe('result');
  });

  it('is safe under concurrent runs (no shared state)', async () => {
    const [a, b] = await Promise.all([
      pipeline.run({ resumeText: RESUME, jobText: JOB }),
      pipeline.run({
        resumeText:
          'Plain Person\nI answer phones and file paperwork for a small office every day, nothing technical at all really.',
        jobText: JOB,
      }),
    ]);
    expect(a.score.overall).toBeGreaterThan(b.score.overall);
    expect(a.id).not.toBe(b.id);
  });

  it('rejects missing and too-short input', async () => {
    await expect(pipeline.run({ jobText: JOB })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(
      pipeline.run({ resumeText: 'short', jobText: JOB }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
  });

  it('rejects fake PDFs and unsupported types', async () => {
    const fake = {
      originalname: 'cv.pdf',
      mimetype: 'application/pdf',
      size: 10,
      buffer: Buffer.from('not a pdf at all'),
    };
    await expect(intake.parse('resume', fake)).rejects.toBeInstanceOf(
      BadRequestException,
    );
    const exe = {
      originalname: 'cv.exe',
      mimetype: 'application/octet-stream',
      size: 10,
      buffer: Buffer.from('MZ'),
    };
    await expect(intake.parse('resume', exe)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('reads plain-text uploads', async () => {
    const f = {
      originalname: 'cv.txt',
      mimetype: 'text/plain',
      size: RESUME.length,
      buffer: Buffer.from(RESUME),
    };
    const doc = await intake.parse('resume', f);
    expect(doc.fileName).toBe('cv.txt');
    expect(doc.text).toContain('Aarav Sharma');
  });
});

describe('PipelineService (Gemini path with a stub)', () => {
  const stub = (impl: (label: string) => unknown) =>
    ({
      enabled: true,
      models: ['m1'],
      embed: async () => null,
      generateJson: async ({
        label,
        schema,
      }: {
        label: string;
        schema: { parse: (x: unknown) => unknown };
      }) => ({
        data: schema.parse(impl(label)),
        model: 'stub-model',
      }),
    }) as unknown as GeminiService;

  it('corrects hallucinated claims and drops fabricated rewrites', async () => {
    const gem = stub((label) => {
      if (label === 'profiler')
        return {
          candidate: { name: 'Aarav Sharma', skills: ['TypeScript'] },
          job: { title: 'Senior Backend Engineer', yearsRequired: 5 },
          requirements: [
            {
              skill: 'Kafka',
              importance: 'must',
              present: true,
              evidence: 'Built Kafka pipelines',
            }, // hallucinated
            {
              skill: 'Kubernetes',
              importance: 'must',
              present: true,
              evidence: 'Docker and Kubernetes on AWS',
            },
          ],
        };
      if (label === 'committee')
        return {
          members: [
            { persona: 'Recruiter', vote: 'yes' },
            { persona: 'Hiring Manager', vote: 'yes' },
            { persona: 'Tech Lead', vote: 'strong_yes' },
          ],
          consensus: 'ok',
        };
      return {
        summary: 'Good',
        bulletRewrites: [
          {
            original: 'Mentored 4 junior engineers',
            improved: 'Mentored 4 junior engineers, 2 promoted [X]',
            rationale: 'r',
          },
          {
            original: 'Invented a rocket engine at NASA',
            improved: 'x',
            rationale: 'r',
          },
        ],
      };
    });
    const r = await new PipelineService(intake, gem).run({
      resumeText: RESUME,
      jobText: JOB,
    });
    expect(r.engine).toBe('gemini');
    expect(r.model).toBe('stub-model');
    expect(r.requirements.find((x) => x.skill === 'Kafka')).toMatchObject({
      present: false,
      downgraded: true,
    });
    expect(r.requirements.find((x) => x.skill === 'Kubernetes')?.present).toBe(
      true,
    );
    expect(r.coach.bulletRewrites).toHaveLength(1);
    expect(r.committee.decision).toBe('Advance to interview');
    expect(r.warnings.join(' ')).toMatch(/overturned 1/);
  });

  it('falls back per agent and reports hybrid engine', async () => {
    const gem = {
      enabled: true,
      models: ['m1'],
      embed: async () => null,
      generateJson: async ({
        label,
        schema,
      }: {
        label: string;
        schema: { parse: (x: unknown) => unknown };
      }) => {
        if (label !== 'coach')
          throw new LlmError('All Gemini models failed', true);
        return {
          data: schema.parse({ summary: 'S', tailoredSummary: 'T' }),
          model: 'stub-model',
        };
      },
    } as unknown as GeminiService;
    const events: AgentEvent[] = [];
    const r = await new PipelineService(intake, gem).run(
      { resumeText: RESUME, jobText: JOB },
      (e) => events.push(e),
    );
    expect(r.engine).toBe('hybrid');
    expect(
      events.some(
        (e) =>
          e.type === 'agent' &&
          e.agent === 'profiler' &&
          e.status === 'fallback',
      ),
    ).toBe(true);
    expect(r.coach.gaps.length).toBeGreaterThan(0); // filled from heuristics
  });

  it('all agents failing yields heuristic engine, still a full result', async () => {
    const gem = {
      enabled: true,
      models: ['m1'],
      embed: async () => null,
      generateJson: async () => {
        throw new LlmError('down', true);
      },
    } as unknown as GeminiService;
    const r = await new PipelineService(intake, gem).run({
      resumeText: RESUME,
      jobText: JOB,
    });
    expect(r.engine).toBe('heuristic');
    expect(r.committee.members).toHaveLength(3);
  });
});
