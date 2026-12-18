// Force deterministic mode and a generous rate limit *before* the app reads config,
// so the suite never calls Gemini even if a real key sits in .env.
process.env.GEMINI_API_KEY = '';
process.env.THROTTLE_PER_MINUTE = '1000';

import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { JOB, RESUME } from '../src/analysis/__fixtures__/samples';

describe('HTTP API (e2e, deterministic engine)', () => {
  let app: INestApplication;
  const http = () => request(app.getHttpServer() as App);

  beforeAll(async () => {
    const mod = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = mod.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(() => app.close());

  it('GET /api/health reports the heuristic engine', async () => {
    const res = await http().get('/api/health').expect(200);
    expect(res.body).toMatchObject({ status: 'ok', engine: 'heuristic' });
  });

  it('POST /api/analyze (JSON) returns a full report', async () => {
    const res = await http()
      .post('/api/analyze')
      .send({ resumeText: RESUME, jobText: JOB })
      .expect(201);
    expect(res.body.score.overall).toBeGreaterThan(0);
    expect(res.body.score.overall).toBeLessThanOrEqual(100);
    expect(res.body.committee.members).toHaveLength(3);
    expect(res.body.engine).toBe('heuristic');
  });

  it('POST /api/analyze (multipart .txt upload) works', async () => {
    const res = await http()
      .post('/api/analyze')
      .attach('resume', Buffer.from(RESUME), 'resume.txt')
      .attach('job', Buffer.from(JOB), 'job.txt')
      .expect(201);
    expect(res.body.score.grade).toMatch(/^(A\+|A|B|C|D)$/);
  });

  it('rejects an empty request with a 4xx, not a 500', async () => {
    const res = await http().post('/api/analyze').send({});
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
  });

  it('rejects an unsupported or spoofed file type', async () => {
    const res = await http()
      .post('/api/analyze')
      .attach('resume', Buffer.from('MZ\x90\x00 not a pdf'), 'resume.pdf')
      .attach('job', Buffer.from(JOB), 'job.txt');
    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(res.status).toBeLessThan(500);
  });

  it('POST /api/analyze/stream emits SSE events ending in a result', async () => {
    const res = await http()
      .post('/api/analyze/stream')
      .send({ resumeText: RESUME, jobText: JOB })
      .buffer(true)
      .parse((r, cb) => {
        let data = '';
        r.setEncoding('utf8');
        r.on('data', (c: string) => (data += c));
        r.on('end', () => cb(null, data));
      })
      .expect(200);
    expect(res.headers['content-type']).toMatch(/text\/event-stream/);
    const events = (res.body as string)
      .split('\n\n')
      .filter((l) => l.startsWith('data: '))
      .map((l) => JSON.parse(l.slice(6)) as { type: string });
    expect(events.length).toBeGreaterThan(5);
    expect(events[events.length - 1].type).toBe('result');
  });

  it('streams an error event (not a hung socket) on bad input', async () => {
    const res = await http()
      .post('/api/analyze/stream')
      .send({})
      .buffer(true)
      .parse((r, cb) => {
        let data = '';
        r.setEncoding('utf8');
        r.on('data', (c: string) => (data += c));
        r.on('end', () => cb(null, data));
      });
    // Either rejected up-front (4xx) or reported as an SSE error event.
    if (res.status === 200) expect(res.body as string).toContain('"error"');
    else expect(res.status).toBeLessThan(500);
  });
});
