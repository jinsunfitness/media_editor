"use client";

import { useEffect, useRef } from "react";

export interface JobResult {
  mediaUrl: string | null;
  caption: {
    caption: string;
    hashtags: string[];
    platform_notes?: string;
  } | null;
  analysis?: {
    content_type: string;
    mood: string;
    setting: string;
    subject: string;
    time_of_day: string;
  } | null;
  style?: {
    style: string;
    pacing: string;
    color_tone: string;
    music_style: string;
    confidence: number;
    reason: string;
  } | null;
}

interface JobResponse {
  jobId: string;
  status: "pending" | "processing" | "done" | "failed";
  result?: JobResult;
  error?: string;
}

interface JobProgressProps {
  jobId: string;
  onDone: (result: JobResult) => void;
  onFailed: (message: string) => void;
}

const POLL_INTERVAL_MS = 2500;

export default function JobProgress({ jobId, onDone, onFailed }: JobProgressProps) {
  // Stable refs so polling closure doesn't capture stale callbacks
  const onDoneRef = useRef(onDone);
  const onFailedRef = useRef(onFailed);
  useEffect(() => { onDoneRef.current = onDone; }, [onDone]);
  useEffect(() => { onFailedRef.current = onFailed; }, [onFailed]);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;

    async function poll() {
      try {
        const res = await fetch(`/api/process-media/${jobId}`);
        if (!res.ok) {
          throw new Error(res.status === 404 ? "Job not found" : "Failed to check status");
        }
        const data: JobResponse = await res.json();
        if (cancelled) return;

        if (data.status === "done") {
          onDoneRef.current(data.result ?? { mediaUrl: null, caption: null });
          return;
        }
        if (data.status === "failed") {
          onFailedRef.current(data.error ?? "Processing failed");
          return;
        }
        timer = setTimeout(poll, POLL_INTERVAL_MS);
      } catch (err) {
        if (!cancelled) {
          onFailedRef.current(err instanceof Error ? err.message : "Network error");
        }
      }
    }

    poll();

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [jobId]);

  return (
    <div className="flex flex-col items-center gap-8 py-10 text-center">
      {/* Animated spinner with pulse ring */}
      <div className="relative flex h-20 w-20 items-center justify-center">
        <div className="absolute inset-0 animate-ping rounded-full bg-indigo-100 opacity-60" />
        <div className="relative flex h-16 w-16 items-center justify-center rounded-full border border-indigo-100 bg-white shadow-sm">
          <svg
            className="h-7 w-7 animate-spin text-indigo-500"
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
          >
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 0 1 8-8V0C5.373 0 0 5.373 0 12h4z" />
          </svg>
        </div>
      </div>

      <div>
        <p className="text-base font-semibold text-slate-900">Editing your media</p>
        <p className="mt-2 text-sm leading-relaxed text-slate-500">
          Analyzing content, applying style,
          <br />
          and writing your caption…
        </p>
      </div>

      {/* Bouncing dots */}
      <div className="flex gap-1.5">
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            className="h-2 w-2 animate-bounce rounded-full bg-indigo-300"
            style={{ animationDelay: `${i * 150}ms` }}
          />
        ))}
      </div>

      <p className="text-xs text-slate-300">Usually takes 20–40 seconds</p>
    </div>
  );
}
