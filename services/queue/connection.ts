import IORedis from "ioredis";

const REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:6379";

/**
 * Create a fresh IORedis connection.
 *
 * BullMQ requires:
 *   - maxRetriesPerRequest: null  (blocks until the command succeeds)
 *   - A separate connection per Queue / Worker / QueueEvents instance
 *
 * Call this factory wherever a connection is needed instead of sharing one.
 */
export function createConnection(): IORedis {
  return new IORedis(REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  });
}
