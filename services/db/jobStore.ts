import { createConnection } from "@/services/queue/connection";
import type { JobStatus, MediaJobRecord } from "@/services/queue/types";
import type { PipelineResult } from "@/pipeline/processMedia";

// Lazy singleton — avoids opening a Redis connection at import time in Next.js
let _redis: ReturnType<typeof createConnection> | null = null;
function getRedis() {
  if (!_redis) _redis = createConnection();
  return _redis;
}

const JOB_TTL_SECONDS = 60 * 60 * 24; // 24 hours
const key = (jobId: string) => `job:${jobId}`;

// ── Write helpers ──────────────────────────────────────────────────────────────

export async function createJobRecord(
  jobId: string,
  mediaUrl: string
): Promise<MediaJobRecord> {
  const record: MediaJobRecord = {
    jobId,
    status: "pending",
    mediaUrl,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  await getRedis().setex(key(jobId), JOB_TTL_SECONDS, JSON.stringify(record));
  return record;
}

export async function updateJobRecord(
  jobId: string,
  status: JobStatus,
  update?: { result?: PipelineResult; error?: string }
): Promise<void> {
  const raw = await getRedis().get(key(jobId));
  if (!raw) return;

  const record: MediaJobRecord = JSON.parse(raw);
  const updated: MediaJobRecord = {
    ...record,
    ...update,
    status,
    updatedAt: Date.now(),
  };
  await getRedis().setex(key(jobId), JOB_TTL_SECONDS, JSON.stringify(updated));
}

// ── Read helper ────────────────────────────────────────────────────────────────

export async function getJobRecord(
  jobId: string
): Promise<MediaJobRecord | null> {
  const raw = await getRedis().get(key(jobId));
  if (!raw) return null;
  return JSON.parse(raw) as MediaJobRecord;
}
