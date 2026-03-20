"use client";

import { useState, useRef } from "react";
import Uploader, { type UploadSubmitPayload } from "@/components/Uploader";
import JobProgress, { type JobResult } from "@/components/JobProgress";
import ResultCard from "@/components/ResultCard";
import TemplateSelector from "./components/TemplateSelector";

// ── Mode ────────────────────────────────────────────────────────────────────

type Mode = "normal" | "viral";

// ── State machine ───────────────────────────────────────────────────────────

type AppState =
  | { phase: "idle" }
  | { phase: "uploading" }
  | { phase: "processing"; jobId: string; submittedUrl: string; mediaType: "image" | "video" }
  | {
      phase: "result";
      mediaUrl: string | null;
      caption: string;
      hashtags: string[];
      /** Original submitted URL — used to re-run caption generation. */
      submittedUrl: string;
      mediaType: "image" | "video";
      /** Raw analysis + style — passed to /api/regenerate-caption. */
      analysis: unknown;
      style: unknown;
      regenerating: boolean;
    }
  | { phase: "error"; message: string };

// ── Page ────────────────────────────────────────────────────────────────────

export default function Home() {
  const [state, setState] = useState<AppState>({ phase: "idle" });
  const [mode, setMode] = useState<Mode>("normal");
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);
  const [tooltipVisible, setTooltipVisible] = useState(false);
  const tooltipTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ── Viral mode toggle ──────────────────────────────────────────────────────

  function toggleViralMode() {
    setMode((m) => (m === "viral" ? "normal" : "viral"));
  }

  function handleTooltipEnter() {
    tooltipTimeout.current = setTimeout(() => setTooltipVisible(true), 300);
  }

  function handleTooltipLeave() {
    if (tooltipTimeout.current) clearTimeout(tooltipTimeout.current);
    setTooltipVisible(false);
  }

  // ── Upload + enqueue ───────────────────────────────────────────────────────

  async function handleSubmit({ file, url, mediaType }: UploadSubmitPayload) {
    setState({ phase: "uploading" });

    try {
      let submittedUrl = url;

      if (file) {
        const fd = new FormData();
        fd.append("file", file);
        const res = await fetch("/api/upload", { method: "POST", body: fd });
        if (!res.ok) {
          const err = await res.json().catch(() => ({})) as { error?: string };
          throw new Error(err.error ?? "File upload failed");
        }
        const { url: uploaded } = await res.json() as { url: string };
        submittedUrl = uploaded;
      }

      const res = await fetch("/api/process-media", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mediaUrl: submittedUrl,
          mediaType,
          mode,
          ...(selectedTemplateId ? { templateId: selectedTemplateId } : {}),
        }),
      });

      if (!res.ok) {
        const err = await res.json().catch(() => ({})) as { error?: string };
        throw new Error(err.error ?? "Failed to start processing");
      }

      const { jobId } = await res.json() as { jobId: string };
      setState({ phase: "processing", jobId, submittedUrl, mediaType });
    } catch (err) {
      setState({ phase: "error", message: err instanceof Error ? err.message : "Something went wrong" });
    }
  }

  // ── Job done ───────────────────────────────────────────────────────────────

  function handleJobDone(result: JobResult) {
    if (state.phase !== "processing") return;
    setState({
      phase: "result",
      mediaUrl: result.mediaUrl,
      caption: result.caption?.caption ?? "",
      hashtags: result.caption?.hashtags ?? [],
      submittedUrl: state.submittedUrl,
      mediaType: state.mediaType,
      analysis: (result as unknown as { analysis: unknown }).analysis ?? null,
      style: (result as unknown as { style: unknown }).style ?? null,
      regenerating: false,
    });
  }

  function handleJobFailed(message: string) {
    setState({ phase: "error", message });
  }

  // ── Caption editing ────────────────────────────────────────────────────────

  function handleCaptionChange(caption: string) {
    if (state.phase !== "result") return;
    setState({ ...state, caption });
  }

  // ── Regenerate caption ─────────────────────────────────────────────────────

  async function handleRegenerate() {
    if (state.phase !== "result" || state.regenerating) return;
    setState({ ...state, regenerating: true });

    try {
      const res = await fetch("/api/regenerate-caption", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ analysis: state.analysis, style: state.style }),
      });

      if (!res.ok) throw new Error("Regeneration failed");

      const { caption, hashtags } = await res.json() as { caption: string; hashtags: string[] };
      setState((s) =>
        s.phase === "result" ? { ...s, caption, hashtags, regenerating: false } : s
      );
    } catch {
      // Silently restore — keep existing caption
      setState((s) => (s.phase === "result" ? { ...s, regenerating: false } : s));
    }
  }

  // ── Reset ──────────────────────────────────────────────────────────────────

  function reset() {
    setState({ phase: "idle" });
  }

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <main className="min-h-screen bg-white px-5 pb-16 pt-12">
      <div className="mx-auto w-full max-w-sm">

        {/* Header — hidden once we have a result to maximise screen space */}
        {state.phase !== "result" && (
          <header className="mb-10 text-center">
            <div className="mb-3 inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-indigo-600">
              <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor" className="h-5 w-5 text-white">
                <path d="M12 9a3.75 3.75 0 1 0 0 7.5A3.75 3.75 0 0 0 12 9z" />
                <path fillRule="evenodd" d="M9.344 3.071a49.52 49.52 0 0 1 5.312 0c.967.052 1.83.585 2.332 1.39l.821 1.317c.24.383.645.643 1.11.71.386.054.77.113 1.152.177 1.432.239 2.429 1.493 2.429 2.909V18a3 3 0 0 1-3 3h-15a3 3 0 0 1-3-3V9.574c0-1.416.997-2.67 2.429-2.909.382-.064.766-.123 1.151-.178a1.56 1.56 0 0 0 1.11-.71l.822-1.315a2.942 2.942 0 0 1 2.332-1.39zM6.75 12.75a5.25 5.25 0 1 1 10.5 0 5.25 5.25 0 0 1-10.5 0zm12-1.5a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5z" clipRule="evenodd" />
              </svg>
            </div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">AI Editor</h1>
            <p className="mt-1 text-sm text-slate-500">
              Upload media. Get a cinematic edit&nbsp;+&nbsp;caption.
            </p>
          </header>
        )}

        {/* Viral Mode toggle — visible before result phase */}
        {state.phase !== "result" && (
          <div className={[
            "mb-6 rounded-2xl border px-4 py-3 transition-colors duration-200",
            mode === "viral"
              ? "border-indigo-200 bg-indigo-50"
              : "border-slate-100 bg-slate-50",
          ].join(" ")}>
            <div className="flex items-center justify-between">
              <div className="relative">
                <div
                  className="flex cursor-default items-center gap-1.5"
                  onMouseEnter={handleTooltipEnter}
                  onMouseLeave={handleTooltipLeave}
                  onFocus={handleTooltipEnter}
                  onBlur={handleTooltipLeave}
                >
                  <p className="text-sm font-medium text-slate-700">Viral Mode</p>
                  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="h-3.5 w-3.5 text-slate-400">
                    <path fillRule="evenodd" d="M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0ZM8.94 6.94a.75.75 0 1 1-1.061-1.061 3 3 0 1 1 2.871 5.026v.345a.75.75 0 0 1-1.5 0v-.5c0-.72.57-1.172 1.081-1.287A1.5 1.5 0 1 0 8.94 6.94ZM10 15a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z" clipRule="evenodd" />
                  </svg>
                </div>

                {/* Tooltip */}
                {tooltipVisible && (
                  <div className="absolute bottom-full left-0 z-10 mb-2 w-60 rounded-xl border border-slate-200 bg-white p-3 shadow-lg">
                    <p className="text-xs font-medium text-slate-800">Optimises for reach &amp; engagement</p>
                    <ul className="mt-1.5 space-y-1 text-xs text-slate-500">
                      <li>Shorter, faster clip segments (1–3s)</li>
                      <li>High-contrast colour grading + sharpen</li>
                      <li>Attention-grabbing text in the first 1.5s</li>
                      <li>Captions written for shares &amp; saves</li>
                    </ul>
                  </div>
                )}
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={mode === "viral"}
                onClick={toggleViralMode}
                className={[
                  "relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2",
                  mode === "viral" ? "bg-indigo-600" : "bg-slate-200",
                ].join(" ")}
              >
                <span
                  className={[
                    "pointer-events-none inline-block h-5 w-5 rounded-full bg-white shadow ring-0 transition-transform duration-200",
                    mode === "viral" ? "translate-x-5" : "translate-x-0",
                  ].join(" ")}
                />
              </button>
            </div>

            {/* Expanded description when viral mode is active */}
            {mode === "viral" && (
              <p className="mt-2 text-xs text-indigo-500">
                Editing + captions are optimised for maximum scroll-stop impact
              </p>
            )}
          </div>
        )}

        {/* Phases */}
        {state.phase === "idle" && (
          <div className="flex flex-col gap-6">
            <Uploader onSubmit={handleSubmit} />
            <TemplateSelector
              selectedId={selectedTemplateId}
              onSelect={setSelectedTemplateId}
            />
          </div>
        )}

        {state.phase === "uploading" && (
          <div className="flex flex-col items-center gap-4 py-20">
            <Spinner />
            <p className="text-sm text-slate-500">Uploading…</p>
          </div>
        )}

        {state.phase === "processing" && (
          <JobProgress
            jobId={state.jobId}
            onDone={handleJobDone}
            onFailed={handleJobFailed}
          />
        )}

        {state.phase === "result" && (
          <ResultCard
            mediaUrl={state.mediaUrl}
            caption={state.caption}
            hashtags={state.hashtags}
            onCaptionChange={handleCaptionChange}
            onRegenerate={handleRegenerate}
            regenerating={state.regenerating}
            onReset={reset}
          />
        )}

        {state.phase === "error" && (
          <ErrorState message={state.message} onRetry={reset} />
        )}

      </div>
    </main>
  );
}

// ── Small shared components ──────────────────────────────────────────────────

function Spinner() {
  return (
    <svg className="h-6 w-6 animate-spin text-indigo-500" xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24">
      <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
      <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 0 1 8-8V0C5.373 0 0 5.373 0 12h4z" />
    </svg>
  );
}

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="rounded-2xl border border-red-100 bg-red-50 p-6 text-center">
      <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-full bg-red-100">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20" fill="currentColor" className="h-5 w-5 text-red-500">
          <path fillRule="evenodd" d="M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0zm-8-5a.75.75 0 0 1 .75.75v4.5a.75.75 0 0 1-1.5 0v-4.5A.75.75 0 0 1 10 5zm0 10a1 1 0 1 0 0-2 1 1 0 0 0 0 2z" clipRule="evenodd" />
        </svg>
      </div>
      <p className="text-sm font-medium text-red-800">{message}</p>
      <button
        onClick={onRetry}
        className="mt-4 text-sm font-medium text-slate-500 underline underline-offset-4 hover:text-slate-700"
      >
        Try again
      </button>
    </div>
  );
}
