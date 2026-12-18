"use client";

import { useRef, useState } from "react";
import { Toaster, toast } from "sonner";
import { InputPanel } from "@/components/InputPanel";
import { AGENTS, AgentState, Progress } from "@/components/Progress";
import { Results } from "@/components/Results";
import { Source, streamAnalysis } from "@/lib/analyze";
import { SAMPLE_JOB, SAMPLE_RESUME } from "@/lib/sample";
import type { AnalysisResult } from "@/lib/types";

const empty: Source = { file: null, text: "" };

export default function Home() {
  const [resume, setResume] = useState<Source>(empty);
  const [job, setJob] = useState<Source>(empty);
  const [loading, setLoading] = useState(false);
  const [agents, setAgents] = useState<AgentState>({});
  const [result, setResult] = useState<AnalysisResult | null>(null);
  const abort = useRef<AbortController | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  async function analyze() {
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    setLoading(true);
    setResult(null);
    setAgents({});
    try {
      const r = await streamAnalysis(
        resume,
        job,
        (e) => {
          if (e.type === "agent") setAgents((s) => ({ ...s, [e.agent]: { status: e.status, message: e.message, ms: e.ms } }));
        },
        ctrl.signal,
      );
      setResult(r);
      setTimeout(() => resultRef.current?.scrollIntoView({ behavior: "smooth" }), 50);
    } catch (e) {
      if ((e as Error).name !== "AbortError") toast.error((e as Error).message);
    } finally {
      if (abort.current === ctrl) setLoading(false);
    }
  }

  function cancel() {
    abort.current?.abort();
    abort.current = null;
    setLoading(false);
    setAgents({});
    toast.info("Analysis cancelled");
  }

  return (
    <main className="mx-auto max-w-6xl space-y-8 px-4 py-10 sm:px-6">
      <Toaster richColors position="top-center" />
      <header className="space-y-2">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Resume ↔ Job match, explained</h1>
        <p className="max-w-2xl opacity-70">
          Six specialised agents score your resume against a job description, verify every claim against your actual text,
          and tell you exactly what to fix.
        </p>
      </header>

      <InputPanel
        resume={resume}
        job={job}
        setResume={setResume}
        setJob={setJob}
        loading={loading}
        onAnalyze={analyze}
        onCancel={cancel}
        onLoadSample={() => {
          setResume({ file: null, text: SAMPLE_RESUME });
          setJob({ file: null, text: SAMPLE_JOB });
        }}
      />

      {(loading || Object.keys(agents).length > 0) && !result && <Progress state={agents} />}
      {result && (
        <div ref={resultRef} className="scroll-mt-6">
          <Results r={result} />
        </div>
      )}
      <footer className="pb-6 text-center text-xs opacity-50">
        Scores are guidance, not a verdict. Your documents are processed in memory and never stored. {AGENTS.length} agents.
      </footer>
    </main>
  );
}
