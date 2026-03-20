import type { PipelineResult } from "@/pipeline/processMedia";

// ── Inline user preferences (resolved before enqueue, not re-fetched in worker) ─

export interface InlineUserPreferences {
  preferredStyles:     string[];
  preferredPacing:     string | null;
  preferredColorTone:  string | null;
  preferredMusicStyle: string | null;
}

// ── Job input (enqueued with each job) ────────────────────────────────────────

export interface MediaJobData {
  mediaUrl:    string;
  mediaType:   "image" | "video";
  mode?:       "normal" | "viral";
  templateId?: string;
  userId?:     string;
  userPreferences?: InlineUserPreferences;
}

// ── Job record (persisted in Redis by the job store) ──────────────────────────

export type JobStatus = "pending" | "processing" | "done" | "failed";

export interface MediaJobRecord {
  jobId: string;
  status: JobStatus;
  mediaUrl: string;
  createdAt: number;
  updatedAt: number;
  result?: PipelineResult;
  error?: string;
}
