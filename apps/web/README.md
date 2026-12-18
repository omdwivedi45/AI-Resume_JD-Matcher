# Web (Next.js)

UI for the Resume ↔ JD Matcher: upload or paste a resume and job description, watch the six agents work live (Server-Sent Events), then explore the score, requirement evidence, ATS checks, committee votes and coaching plan. Reports can be downloaded as JSON.

```bash
npm install
npm run dev        # http://localhost:3000  (needs the API on :4000)
npm run lint
npm run build
```

Set `NEXT_PUBLIC_API_URL` (default `http://localhost:4000/api`) in `.env.local` to point at another API.

`src/lib/types.ts` is a copy of `apps/api/src/common/types.ts`. After changing the API types run `npm run sync-types`.
