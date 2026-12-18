# Resume ↔ JD Matcher

Scores a resume against a job description with six cooperating agents, **verifies every AI claim against the resume text**, and returns an explainable report: score breakdown, requirement-by-requirement evidence, ATS readiness, a simulated hiring committee and a coaching plan.

```
apps/api   NestJS API  (REST + Server-Sent Events)
apps/web   Next.js UI  (live agent progress, results dashboard)
legacy/    original Python/Streamlit prototype (kept for reference)
```

## Run it

```bash
cp .env.example .env            # add GEMINI_API_KEY (optional, see below)
cd apps/api && npm install && npm run start:dev      # http://localhost:4000/api  (docs: /api/docs)
cd apps/web && npm install && npm run dev            # http://localhost:3000
```

**No API key?** It still works: a deterministic engine (skills taxonomy, TF-IDF similarity, rule-based ATS/committee/coach) produces a full report. With a key, Gemini upgrades profiling, semantic similarity (embeddings), the committee and the coach. If a model is overloaded the next one in `GEMINI_MODEL` → `GEMINI_FALLBACK_MODELS` is tried; if all fail that agent falls back to the deterministic engine and the UI says so (`engine: gemini | hybrid | heuristic`).

## Pipeline

`intake → profiler → matcher → ats → committee ∥ coach`

| Agent | Job |
|---|---|
| intake | Validate and extract PDF/DOCX/TXT (magic bytes, size, encryption, scanned-PDF detection) |
| profiler | Candidate + job profile and must/nice requirements with evidence quotes |
| matcher | Embedding (or TF-IDF) similarity + skills, must-have, experience → weighted 0-100 score |
| ats | 9 parse/format/keyword checks and JD keyword coverage |
| committee | Recruiter, Hiring Manager, Tech Lead votes; the **decision is computed in code** from the votes |
| coach | Gaps, bullet rewrites, tailored summary, week-by-week roadmap |

### Trust and safety design
- **Grounding verifier**: an LLM claim that a skill is present is rejected unless the resume actually mentions it; rewrites must quote real resume lines. Corrections are shown in the UI.
- **Prompt-injection hardening**: documents are delimited as data, the system prompts forbid following embedded instructions, and the verifier makes injected claims ineffective.
- Uploads are validated, kept in memory only, never stored; helmet, CORS allow-list and rate limiting are on.

## API

`POST /api/analyze` and `POST /api/analyze/stream` (SSE). Send `multipart/form-data` with `resume`/`job` files and/or `resumeText`/`jobText` fields, or JSON with the text fields. `GET /api/health`. Shared types live in `apps/api/src/common/types.ts`; run `npm run sync-types` in `apps/web` after changing them.

## Test

```bash
cd apps/api && npm test && npm run build
cd apps/web && npm run lint && npm run build
```

Scores are guidance, not a hiring decision.
