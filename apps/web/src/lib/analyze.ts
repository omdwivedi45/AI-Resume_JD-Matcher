import type { AgentEvent, AnalysisResult } from "./types";

export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";

export interface Source {
  file: File | null;
  text: string;
}

/** POST the documents and consume the SSE stream, calling onEvent for each AgentEvent. */
export async function streamAnalysis(
  resume: Source,
  job: Source,
  onEvent: (e: AgentEvent) => void,
  signal?: AbortSignal,
): Promise<AnalysisResult> {
  const form = new FormData();
  if (resume.file) form.append("resume", resume.file);
  else form.append("resumeText", resume.text);
  if (job.file) form.append("job", job.file);
  else form.append("jobText", job.text);

  let res: Response;
  try {
    res = await fetch(`${API_URL}/analyze/stream`, { method: "POST", body: form, signal });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new Error("Cannot reach the analysis server. Is the API running?");
  }
  if (!res.ok || !res.body) {
    const body = await res.json().catch(() => null);
    const msg = body?.message;
    throw new Error(Array.isArray(msg) ? msg.join(", ") : (msg ?? `Server error (${res.status})`));
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let result: AnalysisResult | null = null;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const frames = buffer.split("\n\n");
    buffer = frames.pop() ?? "";
    for (const frame of frames) {
      const line = frame.split("\n").find((l) => l.startsWith("data: "));
      if (!line) continue;
      const evt = JSON.parse(line.slice(6)) as AgentEvent;
      if (evt.type === "error") throw new Error(evt.message);
      if (evt.type === "result") result = evt.result;
      onEvent(evt);
    }
  }
  if (!result) throw new Error("The analysis ended without a result. Please try again.");
  return result;
}
