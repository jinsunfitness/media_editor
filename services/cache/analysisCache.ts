/**
 * Analysis cache — avoids re-calling Claude for content we've already seen.
 *
 * Two cache levels:
 *   1. analysisCache  — keyed on mediaUrl. If the same URL is uploaded again,
 *                       we skip analyzeContent entirely.
 *   2. styleCache     — keyed on a "content fingerprint" derived from the
 *                       analysis result. Similar content (same content_type +
 *                       mood + setting) reuses the same style decision.
 *
 * Storage: Redis with TTL. Falls through gracefully if Redis is unavailable.
 */

import { createConnection } from "@/services/queue/connection";

// ── TTLs ───────────────────────────────────────────────────────────────────────

const ANALYSIS_TTL_S = 60 * 60 * 24 * 7;  // 7 days  — URL content rarely changes
const STYLE_TTL_S    = 60 * 60 * 24 * 3;  // 3 days  — style decisions are reusable

// ── Key builders ───────────────────────────────────────────────────────────────

export function analysisKey(mediaUrl: string): string {
  // Encode the URL to make a safe Redis key
  const encoded = Buffer.from(mediaUrl).toString("base64url");
  return `cache:analysis:${encoded}`;
}

/**
 * A "content fingerprint" groups visually similar content so we can reuse style
 * decisions without calling Claude. Two pieces of content share a fingerprint if
 * they have the same content_type, mood, and the same first word of the setting.
 *
 * This is intentionally coarse — same gym + same energy → same style makes sense.
 */
export function styleFingerprint(analysis: {
  content_type: string;
  mood: string;
  setting: string;
}): string {
  const settingSlug = analysis.setting
    .toLowerCase()
    .split(/[\s,]+/)[0]   // first word only
    .replace(/[^a-z0-9]/g, "");
  const moodSlug = analysis.mood
    .toLowerCase()
    .split(/[\s,]+/)[0]
    .replace(/[^a-z0-9]/g, "");
  const typeSlug = analysis.content_type
    .toLowerCase()
    .replace(/\s+/g, "_")
    .replace(/[^a-z0-9_]/g, "");
  return `cache:style:${typeSlug}:${moodSlug}:${settingSlug}`;
}

// ── Cache client ───────────────────────────────────────────────────────────────

let _redis: ReturnType<typeof createConnection> | null = null;

function getRedis() {
  if (!_redis) _redis = createConnection();
  return _redis;
}

// ── Generic helpers ────────────────────────────────────────────────────────────

async function cacheGet<T>(key: string): Promise<T | null> {
  try {
    const raw = await getRedis().get(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;  // cache miss on any error — never block the pipeline
  }
}

async function cacheSet<T>(key: string, value: T, ttlSeconds: number): Promise<void> {
  try {
    await getRedis().set(key, JSON.stringify(value), "EX", ttlSeconds);
  } catch {
    // silently swallow — cache write failure is not fatal
  }
}

// ── Public API ─────────────────────────────────────────────────────────────────

import type { ContentAnalysis, StyleDecision } from "@/services/ai/schemas";

export async function getCachedAnalysis(mediaUrl: string): Promise<ContentAnalysis | null> {
  return cacheGet<ContentAnalysis>(analysisKey(mediaUrl));
}

export async function setCachedAnalysis(
  mediaUrl: string,
  analysis: ContentAnalysis
): Promise<void> {
  return cacheSet(analysisKey(mediaUrl), analysis, ANALYSIS_TTL_S);
}

export async function getCachedStyle(analysis: ContentAnalysis): Promise<StyleDecision | null> {
  return cacheGet<StyleDecision>(styleFingerprint(analysis));
}

export async function setCachedStyle(
  analysis: ContentAnalysis,
  style: StyleDecision
): Promise<void> {
  return cacheSet(styleFingerprint(analysis), style, STYLE_TTL_S);
}
