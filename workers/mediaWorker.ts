/**
 * Media processing worker — run as a separate process:
 *
 *   npx tsx workers/mediaWorker.ts
 *
 * Set REDIS_URL and ANTHROPIC_API_KEY in the environment before starting.
 */

import "dotenv/config";
import { Worker } from "bullmq";
import { createConnection } from "@/services/queue/connection";
import { MEDIA_QUEUE_NAME } from "@/services/queue/mediaQueue";
import { processMedia } from "@/pipeline/processMedia";
import { updateJobRecord } from "@/services/db/jobStore";
import type { MediaJobData } from "@/services/queue/types";

// ── Worker ─────────────────────────────────────────────────────────────────────

const worker = new Worker<MediaJobData>(
  MEDIA_QUEUE_NAME,
  async (job) => {
    const { mediaUrl, mediaType, mode, templateId, userPreferences } = job.data;
    const jobId = job.id!;

    console.log(`[worker] processing job ${jobId} — ${mediaUrl}${mode === "viral" ? " [viral]" : ""}`);
    await updateJobRecord(jobId, "processing");

    const result = await processMedia({ mediaUrl, mediaType, mode, templateId, userPreferences });

    await updateJobRecord(jobId, "done", { result });
    console.log(`[worker] completed job ${jobId}`);

    return result;
  },
  {
    connection: createConnection(),
    concurrency: 5,
  }
);

// ── Event hooks ────────────────────────────────────────────────────────────────

worker.on("failed", async (job, error) => {
  if (!job) return;
  console.error(`[worker] failed job ${job.id}: ${error.message}`);
  // Only mark failed after all retry attempts are exhausted
  if (job.attemptsMade >= (job.opts.attempts ?? 1)) {
    await updateJobRecord(job.id!, "failed", { error: error.message });
  }
});

worker.on("error", (err) => {
  console.error("[worker] connection error:", err.message);
});

worker.on("ready", () => {
  console.log(`[worker] ready — listening on queue "${MEDIA_QUEUE_NAME}"`);
});

// ── Graceful shutdown ──────────────────────────────────────────────────────────

async function shutdown(signal: string) {
  console.log(`[worker] ${signal} received — shutting down`);
  await worker.close();
  process.exit(0);
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
