"use client";

import { FileText, Loader2, Sparkles, UploadCloud, X } from "lucide-react";
import { useDropzone } from "react-dropzone";
import clsx from "clsx";
import type { Source } from "@/lib/analyze";

const ACCEPT = {
  "application/pdf": [".pdf"],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [".docx"],
  "text/plain": [".txt"],
};

function Pane({ title, hint, value, onChange }: { title: string; hint: string; value: Source; onChange: (s: Source) => void }) {
  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({
    accept: ACCEPT,
    maxFiles: 1,
    maxSize: 5 * 1024 * 1024,
    noClick: true,
    noKeyboard: true,
    onDrop: (files) => files[0] && onChange({ file: files[0], text: "" }),
  });

  return (
    <div
      {...getRootProps()}
      className={clsx(
        "flex flex-col rounded-2xl border bg-white/60 p-4 shadow-sm transition dark:bg-white/5",
        isDragActive ? "border-indigo-500 ring-2 ring-indigo-500/30" : "border-black/10 dark:border-white/10",
      )}
    >
      <input {...getInputProps()} />
      <div className="mb-3 flex items-center justify-between">
        <h2 className="font-semibold">{title}</h2>
        <button type="button" onClick={open} className="inline-flex items-center gap-1.5 rounded-lg border border-black/10 px-2.5 py-1 text-xs font-medium hover:bg-black/5 dark:border-white/15 dark:hover:bg-white/10">
          <UploadCloud size={14} /> Upload PDF / DOCX / TXT
        </button>
      </div>
      {value.file ? (
        <div className="flex flex-1 items-center justify-between gap-3 rounded-xl bg-indigo-500/10 p-4">
          <span className="flex min-w-0 items-center gap-2 text-sm">
            <FileText size={18} className="shrink-0 text-indigo-500" />
            <span className="truncate">{value.file.name}</span>
            <span className="shrink-0 text-xs opacity-60">{Math.max(1, Math.round(value.file.size / 1024))} KB</span>
          </span>
          <button type="button" aria-label="Remove file" onClick={() => onChange({ file: null, text: "" })} className="rounded-md p-1 hover:bg-black/10 dark:hover:bg-white/10">
            <X size={16} />
          </button>
        </div>
      ) : (
        <textarea
          value={value.text}
          onChange={(e) => onChange({ file: null, text: e.target.value })}
          placeholder={hint}
          spellCheck={false}
          className="min-h-56 flex-1 resize-y rounded-xl border border-black/10 bg-transparent p-3 text-sm outline-none focus:border-indigo-500 dark:border-white/10"
        />
      )}
      {!value.file && <p className="mt-2 text-xs opacity-60">Paste text, or drop a file anywhere on this card.</p>}
    </div>
  );
}

export function InputPanel(props: {
  resume: Source;
  job: Source;
  setResume: (s: Source) => void;
  setJob: (s: Source) => void;
  loading: boolean;
  onAnalyze: () => void;
  onCancel: () => void;
  onLoadSample: () => void;
}) {
  const ready = (props.resume.file || props.resume.text.trim().length >= 80) && (props.job.file || props.job.text.trim().length >= 40);
  return (
    <section className="space-y-4">
      <div className="grid gap-4 md:grid-cols-2">
        <Pane title="Your resume" hint="Paste your resume text here…" value={props.resume} onChange={props.setResume} />
        <Pane title="Job description" hint="Paste the job description here…" value={props.job} onChange={props.setJob} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={!ready || props.loading}
          onClick={props.onAnalyze}
          className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 font-semibold text-white shadow transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {props.loading ? <Loader2 size={18} className="animate-spin" /> : <Sparkles size={18} />}
          {props.loading ? "Analysing…" : "Analyse match"}
        </button>
        {props.loading && (
          <button type="button" onClick={props.onCancel} className="rounded-xl border border-black/15 px-4 py-2.5 text-sm font-medium hover:bg-black/5 dark:border-white/20 dark:hover:bg-white/10">
            Cancel
          </button>
        )}
        <button type="button" onClick={props.onLoadSample} disabled={props.loading} className="text-sm underline-offset-4 hover:underline disabled:opacity-50">
          Try a sample
        </button>
        {!ready && <span className="text-xs opacity-60">Add a resume (80+ chars) and a job description (40+ chars).</span>}
      </div>
    </section>
  );
}
