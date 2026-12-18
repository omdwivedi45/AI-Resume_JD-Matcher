"use client";

import { AlertTriangle, CheckCircle2, Loader2, XCircle } from "lucide-react";
import type { AgentId, AgentStatus } from "@/lib/types";

export const AGENTS: { id: AgentId; label: string }[] = [
  { id: "intake", label: "Intake" },
  { id: "profiler", label: "Profiler" },
  { id: "matcher", label: "Matcher" },
  { id: "ats", label: "ATS checker" },
  { id: "committee", label: "Hiring committee" },
  { id: "coach", label: "Career coach" },
];

export type AgentState = Partial<Record<AgentId, { status: AgentStatus; message: string; ms?: number }>>;

const ICON: Record<AgentStatus, React.ReactNode> = {
  running: <Loader2 size={16} className="animate-spin text-indigo-500" />,
  done: <CheckCircle2 size={16} className="text-emerald-500" />,
  fallback: <AlertTriangle size={16} className="text-amber-500" />,
  error: <XCircle size={16} className="text-red-500" />,
};

export function Progress({ state }: { state: AgentState }) {
  return (
    <ol className="space-y-2 rounded-2xl border border-black/10 bg-white/60 p-4 dark:border-white/10 dark:bg-white/5" aria-live="polite">
      {AGENTS.map(({ id, label }) => {
        const s = state[id];
        return (
          <li key={id} className="flex items-start gap-3 text-sm">
            <span className="mt-0.5 w-4">{s ? ICON[s.status] : <span className="block h-2 w-2 translate-x-1 translate-y-1.5 rounded-full bg-black/20 dark:bg-white/20" />}</span>
            <div className="min-w-0 flex-1">
              <div className="font-medium">{label}{s?.ms !== undefined && <span className="ml-2 text-xs font-normal opacity-50">{(s.ms / 1000).toFixed(1)}s</span>}</div>
              <div className="truncate text-xs opacity-70">{s?.message ?? "Waiting…"}</div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
