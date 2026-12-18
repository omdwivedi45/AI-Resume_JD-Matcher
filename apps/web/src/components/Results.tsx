"use client";

import { AlertTriangle, CheckCircle2, Download, ThumbsDown, ThumbsUp, XCircle } from "lucide-react";
import { PolarAngleAxis, PolarGrid, Radar, RadarChart, ResponsiveContainer } from "recharts";
import clsx from "clsx";
import type { AnalysisResult, CheckStatus, Vote } from "@/lib/types";

const band = (n: number) => (n >= 72 ? "text-emerald-500" : n >= 52 ? "text-amber-500" : "text-red-500");
const barColor = (n: number) => (n >= 72 ? "bg-emerald-500" : n >= 52 ? "bg-amber-500" : "bg-red-500");

function Card({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={clsx("rounded-2xl border border-black/10 bg-white/60 p-5 shadow-sm dark:border-white/10 dark:bg-white/5", className)}>
      <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide opacity-70">{title}</h3>
      {children}
    </section>
  );
}

function ScoreRing({ value }: { value: number }) {
  const r = 54;
  const c = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 128 128" className="h-40 w-40" role="img" aria-label={`Overall match ${value} out of 100`}>
      <circle cx="64" cy="64" r={r} fill="none" strokeWidth="12" className="stroke-black/10 dark:stroke-white/10" />
      <circle
        cx="64" cy="64" r={r} fill="none" strokeWidth="12" strokeLinecap="round"
        strokeDasharray={c} strokeDashoffset={c * (1 - value / 100)} transform="rotate(-90 64 64)"
        className={clsx("transition-all duration-700", value >= 72 ? "stroke-emerald-500" : value >= 52 ? "stroke-amber-500" : "stroke-red-500")}
      />
      <text x="64" y="64" textAnchor="middle" className="fill-current text-3xl font-bold">{value}</text>
      <text x="64" y="84" textAnchor="middle" className="fill-current text-[10px] opacity-60">out of 100</text>
    </svg>
  );
}

const CHECK_ICON: Record<CheckStatus, React.ReactNode> = {
  pass: <CheckCircle2 size={16} className="shrink-0 text-emerald-500" />,
  warn: <AlertTriangle size={16} className="shrink-0 text-amber-500" />,
  fail: <XCircle size={16} className="shrink-0 text-red-500" />,
};
const VOTE: Record<Vote, { label: string; cls: string }> = {
  strong_yes: { label: "Strong yes", cls: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" },
  yes: { label: "Yes", cls: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" },
  maybe: { label: "Maybe", cls: "bg-amber-500/15 text-amber-600 dark:text-amber-400" },
  no: { label: "No", cls: "bg-red-500/15 text-red-600 dark:text-red-400" },
};

export function Results({ r }: { r: AnalysisResult }) {
  const b = r.score.breakdown;
  const radar = [
    { k: "Semantic", v: b.semantic }, { k: "Skills", v: b.skills }, { k: "Must-haves", v: b.mustHave },
    { k: "Experience", v: b.experience }, { k: "ATS", v: b.ats },
  ];
  const must = r.requirements.filter((x) => x.importance === "must");
  const nice = r.requirements.filter((x) => x.importance === "nice");

  const download = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(r, null, 2)], { type: "application/json" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `match-report-${r.id.slice(0, 8)}.json` });
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {r.warnings.length > 0 && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-sm">
          {r.warnings.map((w) => <p key={w}>⚠ {w}</p>)}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-3">
        <Card title="Overall match" className="flex flex-col items-center text-center">
          <ScoreRing value={r.score.overall} />
          <div className={clsx("mt-2 text-3xl font-bold", band(r.score.overall))}>{r.score.grade}</div>
          <p className="mt-1 text-sm">{r.score.verdict}</p>
          <p className="mt-3 text-xs opacity-60">
            Engine: {r.engine}{r.model ? ` · ${r.model}` : ""} · similarity via {r.score.semanticMethod} · {(r.durationMs / 1000).toFixed(1)}s
          </p>
          <button onClick={download} className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-black/10 px-3 py-1.5 text-xs hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/10">
            <Download size={14} /> Download report (JSON)
          </button>
        </Card>

        <Card title="Score breakdown" className="lg:col-span-2">
          <div className="grid items-center gap-4 md:grid-cols-2">
            <div className="h-56" aria-hidden>
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={radar} outerRadius="75%">
                  <PolarGrid strokeOpacity={0.25} />
                  <PolarAngleAxis dataKey="k" tick={{ fontSize: 11, fill: "currentColor" }} />
                  <Radar dataKey="v" stroke="#6366f1" fill="#6366f1" fillOpacity={0.35} isAnimationActive={false} />
                </RadarChart>
              </ResponsiveContainer>
            </div>
            <ul className="space-y-3">
              {radar.map((x, i) => {
                const key = (["semantic", "skills", "mustHave", "experience", "ats"] as const)[i];
                return (
                  <li key={x.k} className="text-sm">
                    <div className="mb-1 flex justify-between"><span>{x.k} <span className="opacity-50">({Math.round(r.score.weights[key] * 100)}%)</span></span><span className="font-semibold">{x.v}</span></div>
                    <div className="h-2 overflow-hidden rounded-full bg-black/10 dark:bg-white/10"><div className={clsx("h-full rounded-full", barColor(x.v))} style={{ width: `${x.v}%` }} /></div>
                  </li>
                );
              })}
            </ul>
          </div>
        </Card>
      </div>

      <Card title={`Requirements · ${r.requirements.filter((x) => x.present).length}/${r.requirements.length} matched`}>
        <div className="grid gap-5 md:grid-cols-2">
          {[["Must-have", must], ["Nice-to-have", nice]].map(([label, list]) => (
            <div key={label as string}>
              <h4 className="mb-2 text-xs font-semibold opacity-60">{label as string}</h4>
              <ul className="space-y-2">
                {(list as typeof must).length === 0 && <li className="text-sm opacity-50">None detected.</li>}
                {(list as typeof must).map((q) => (
                  <li key={q.skill} className="flex gap-2 text-sm">
                    {q.present ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-500" /> : <XCircle size={16} className="mt-0.5 shrink-0 text-red-500" />}
                    <div className="min-w-0">
                      <span className="font-medium">{q.skill}</span>
                      {q.downgraded && <span className="ml-2 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-600 dark:text-amber-400" title="The AI claimed this, but the resume text doesn't support it">AI claim corrected</span>}
                      {q.evidence && <p className="truncate text-xs opacity-60" title={q.evidence}>“{q.evidence}”</p>}
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        {r.extraSkills.length > 0 && (
          <p className="mt-4 text-xs opacity-70">Also on your resume: {r.extraSkills.join(", ")}</p>
        )}
      </Card>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title={`ATS readiness · ${r.ats.score}/100`}>
          <ul className="space-y-2">
            {r.ats.checks.map((c) => (
              <li key={c.id} className="flex gap-2 text-sm">{CHECK_ICON[c.status]}<div><span className="font-medium">{c.label}</span><p className="text-xs opacity-70">{c.detail}</p></div></li>
            ))}
          </ul>
          <h4 className="mb-2 mt-4 text-xs font-semibold opacity-60">Job keywords (job → resume mentions)</h4>
          <div className="flex flex-wrap gap-1.5">
            {r.ats.keywords.map((k) => (
              <span key={k.term} className={clsx("rounded-full px-2.5 py-1 text-xs", k.resumeCount ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300" : "bg-red-500/15 text-red-700 dark:text-red-300")}>
                {k.term} · {k.jdCount}→{k.resumeCount}
              </span>
            ))}
          </div>
        </Card>

        <Card title={`Hiring committee · ${r.committee.decision}`}>
          <p className="mb-3 text-sm">{r.committee.consensus}</p>
          <div className="space-y-3">
            {r.committee.members.map((m) => (
              <div key={m.persona} className="rounded-xl border border-black/10 p-3 dark:border-white/10">
                <div className="flex items-center justify-between gap-2">
                  <div><div className="font-medium">{m.persona}</div><div className="text-xs opacity-60">{m.focus}</div></div>
                  <span className={clsx("rounded-full px-2.5 py-1 text-xs font-semibold", VOTE[m.vote].cls)}>{VOTE[m.vote].label} · {Math.round(m.confidence * 100)}%</span>
                </div>
                <p className="mt-2 text-sm">{m.rationale}</p>
                {m.praise.map((p) => <p key={p} className="mt-1 flex gap-1.5 text-xs text-emerald-600 dark:text-emerald-400"><ThumbsUp size={12} className="mt-0.5 shrink-0" />{p}</p>)}
                {m.concerns.map((p) => <p key={p} className="mt-1 flex gap-1.5 text-xs text-red-600 dark:text-red-400"><ThumbsDown size={12} className="mt-0.5 shrink-0" />{p}</p>)}
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card title="Coach: how to improve">
        <p className="mb-4 text-sm">{r.coach.summary}</p>
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="space-y-4">
            {r.coach.gaps.length > 0 && (
              <div>
                <h4 className="mb-2 text-xs font-semibold opacity-60">Skill gaps</h4>
                <ul className="space-y-2">{r.coach.gaps.map((g) => <li key={g.skill} className="text-sm"><span className="font-medium">{g.skill}</span>: {g.why}<p className="text-xs opacity-70">→ {g.howToClose}</p></li>)}</ul>
              </div>
            )}
            {r.coach.suggestions.length > 0 && (
              <div><h4 className="mb-2 text-xs font-semibold opacity-60">Suggestions</h4><ul className="list-disc space-y-1 pl-5 text-sm">{r.coach.suggestions.map((s) => <li key={s}>{s}</li>)}</ul></div>
            )}
            {r.coach.tailoredSummary && (
              <div><h4 className="mb-2 text-xs font-semibold opacity-60">Tailored summary (draft)</h4><p className="rounded-xl bg-indigo-500/10 p-3 text-sm">{r.coach.tailoredSummary}</p></div>
            )}
          </div>
          <div className="space-y-4">
            {r.coach.bulletRewrites.length > 0 && (
              <div>
                <h4 className="mb-2 text-xs font-semibold opacity-60">Bullet rewrites</h4>
                <ul className="space-y-3">{r.coach.bulletRewrites.map((b) => (
                  <li key={b.original} className="rounded-xl border border-black/10 p-3 text-sm dark:border-white/10">
                    <p className="line-through opacity-50">{b.original}</p>
                    <p className="mt-1">{b.improved}</p>
                    <p className="mt-1 text-xs opacity-60">{b.rationale}</p>
                  </li>
                ))}</ul>
              </div>
            )}
            {r.coach.roadmap.length > 0 && (
              <div>
                <h4 className="mb-2 text-xs font-semibold opacity-60">Roadmap</h4>
                <ol className="space-y-2">{r.coach.roadmap.map((w) => (
                  <li key={w.week} className="text-sm"><span className="font-medium">Week {w.week}: {w.focus}</span><ul className="list-disc pl-5 text-xs opacity-80">{w.actions.map((a) => <li key={a}>{a}</li>)}</ul></li>
                ))}</ol>
              </div>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}
