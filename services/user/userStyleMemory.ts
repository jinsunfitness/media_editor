import Redis from "ioredis";
import { prisma } from "@/services/db/prisma";

const REDIS_URL = process.env.REDIS_URL ?? "redis://localhost:6379";
const CACHE_TTL  = 1800; // 30 minutes

let _redis: Redis | null = null;
function getRedis(): Redis {
  if (!_redis) {
    _redis = new Redis(REDIS_URL, { maxRetriesPerRequest: null, lazyConnect: true });
  }
  return _redis;
}

const cacheKey = (userId: string) => `user_prefs:${userId}`;

// ── Public types ────────────────────────────────────────────────────────────

/** Lightweight shape passed into AI services via job data / pipeline input. */
export interface UserPreferences {
  preferredStyles:     string[];  // sorted by frequency, highest first
  preferredPacing:     string | null;
  preferredColorTone:  string | null;
  preferredMusicStyle: string | null;
}

export type UserAction =
  | { type: "template_select"; style: string; pacing?: string; colorTone?: string; musicStyle?: string }
  | { type: "viral_mode";  on: boolean }
  | { type: "regenerate" }
  | { type: "caption_edit" };

// ── Read preferences ────────────────────────────────────────────────────────

export async function getUserPreferences(userId: string): Promise<UserPreferences | null> {
  // 1. Try Redis cache
  try {
    const cached = await getRedis().get(cacheKey(userId));
    if (cached) return JSON.parse(cached) as UserPreferences;
  } catch { /* cache miss — fall through */ }

  // 2. Fetch from DB
  const record = await prisma.userStylePreference.findUnique({ where: { userId } });
  if (!record) return null;

  const prefs = toPreferences(record);

  // 3. Warm cache
  try {
    await getRedis().setex(cacheKey(userId), CACHE_TTL, JSON.stringify(prefs));
  } catch { /* non-fatal */ }

  return prefs;
}

// ── Write preferences ───────────────────────────────────────────────────────

export async function updatePreferencesFromAction(userId: string, action: UserAction) {
  const current = await prisma.userStylePreference.findUnique({ where: { userId } });

  const styleFreq:  Record<string, number> = (current?.styleFrequency  as Record<string, number>) ?? {};
  const pacingFreq: Record<string, number> = (current?.pacingFrequency as Record<string, number>) ?? {};
  const colorFreq:  Record<string, number> = (current?.colorFrequency  as Record<string, number>) ?? {};
  const musicFreq:  Record<string, number> = (current?.musicFrequency  as Record<string, number>) ?? {};

  let viralModeUsages   = current?.viralModeUsages   ?? 0;
  let regenerationCount = current?.regenerationCount ?? 0;
  let captionEditCount  = current?.captionEditCount  ?? 0;
  let totalJobs         = current?.totalJobs         ?? 0;

  switch (action.type) {
    case "template_select":
      increment(styleFreq, action.style);
      if (action.pacing)    increment(pacingFreq, action.pacing);
      if (action.colorTone) increment(colorFreq,  action.colorTone);
      if (action.musicStyle) increment(musicFreq, action.musicStyle);
      totalJobs++;
      break;

    case "viral_mode":
      if (action.on) {
        viralModeUsages++;
        // Viral mode correlates with hype/energetic styles
        increment(styleFreq, "hype",      0.5);
        increment(styleFreq, "energetic", 0.5);
        increment(pacingFreq, "fast");
        increment(colorFreq,  "high_contrast");
        totalJobs++;
      }
      break;

    case "regenerate":
      regenerationCount++;
      break;

    case "caption_edit":
      captionEditCount++;
      break;
  }

  await prisma.userStylePreference.upsert({
    where:  { userId },
    create: { userId, styleFrequency: styleFreq, pacingFrequency: pacingFreq, colorFrequency: colorFreq, musicFrequency: musicFreq, viralModeUsages, regenerationCount, captionEditCount, totalJobs },
    update: {         styleFrequency: styleFreq, pacingFrequency: pacingFreq, colorFrequency: colorFreq, musicFrequency: musicFreq, viralModeUsages, regenerationCount, captionEditCount, totalJobs },
  });

  // Invalidate cache so next read gets fresh data
  try { await getRedis().del(cacheKey(userId)); } catch { /* non-fatal */ }
}

// ── Helpers ─────────────────────────────────────────────────────────────────

function increment(freq: Record<string, number>, key: string, amount = 1) {
  freq[key] = (freq[key] ?? 0) + amount;
}

function topKey(freq: Record<string, number>): string | null {
  const entries = Object.entries(freq);
  if (entries.length === 0) return null;
  return entries.reduce((a, b) => (b[1] > a[1] ? b : a))[0];
}

function sortedKeys(freq: Record<string, number>): string[] {
  return Object.entries(freq)
    .sort(([, a], [, b]) => b - a)
    .map(([k]) => k);
}

function toPreferences(record: {
  styleFrequency:  unknown;
  pacingFrequency: unknown;
  colorFrequency:  unknown;
  musicFrequency:  unknown;
}): UserPreferences {
  const sf = (record.styleFrequency  as Record<string, number>) ?? {};
  const pf = (record.pacingFrequency as Record<string, number>) ?? {};
  const cf = (record.colorFrequency  as Record<string, number>) ?? {};
  const mf = (record.musicFrequency  as Record<string, number>) ?? {};

  return {
    preferredStyles:     sortedKeys(sf),
    preferredPacing:     topKey(pf),
    preferredColorTone:  topKey(cf),
    preferredMusicStyle: topKey(mf),
  };
}
