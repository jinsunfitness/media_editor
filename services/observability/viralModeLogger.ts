import Redis from "ioredis";

const REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:6379";

// Lazy singleton — only connects on first call
let _redis: Redis | null = null;
function getRedis(): Redis {
  if (!_redis) {
    _redis = new Redis(REDIS_URL, { maxRetriesPerRequest: null, lazyConnect: true });
  }
  return _redis;
}

const KEYS = {
  total:   "viral_mode:jobs_total",
  success: "viral_mode:jobs_success",
  failed:  "viral_mode:jobs_failed",
} as const;

// ── Fire-and-forget counters ────────────────────────────────────────────────

export async function recordViralModeStart(): Promise<void> {
  try { await getRedis().incr(KEYS.total); } catch { /* non-fatal */ }
}

export async function recordViralModeSuccess(): Promise<void> {
  try { await getRedis().incr(KEYS.success); } catch { /* non-fatal */ }
}

export async function recordViralModeFailure(): Promise<void> {
  try { await getRedis().incr(KEYS.failed); } catch { /* non-fatal */ }
}

// ── Metrics read ────────────────────────────────────────────────────────────

export async function getViralModeMetrics() {
  try {
    const [total, success, failed] = await Promise.all([
      getRedis().get(KEYS.total),
      getRedis().get(KEYS.success),
      getRedis().get(KEYS.failed),
    ]);
    const t = Number(total  ?? 0);
    const s = Number(success ?? 0);
    const f = Number(failed  ?? 0);
    return {
      total:       t,
      success:     s,
      failed:      f,
      pending:     t - s - f,
      successRate: t > 0 ? Math.round((s / t) * 100) : 0,
    };
  } catch {
    return { total: 0, success: 0, failed: 0, pending: 0, successRate: 0 };
  }
}
