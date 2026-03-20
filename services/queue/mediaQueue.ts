import { Queue } from "bullmq";
import { createConnection } from "./connection";
import type { MediaJobData } from "./types";

export const MEDIA_QUEUE_NAME = "media-processing";

export const mediaQueue = new Queue<MediaJobData>(MEDIA_QUEUE_NAME, {
  connection: createConnection(),
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 5_000 },
    // Keep completed/failed jobs in Redis for 24 h so the poll route can read them
    removeOnComplete: { age: 60 * 60 * 24 },
    removeOnFail: { age: 60 * 60 * 24 },
  },
});
