/**
 * Unit tests for userStyleMemory service.
 * Prisma and Redis are mocked — no real DB or Redis connection required.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// vi.hoisted ensures these exist before vi.mock factories run
const { mockFindUnique, mockUpsert, mockGet, mockSetex, mockDel } = vi.hoisted(() => ({
  mockFindUnique: vi.fn(),
  mockUpsert:     vi.fn(),
  mockGet:        vi.fn(),
  mockSetex:      vi.fn(),
  mockDel:        vi.fn(),
}));

vi.mock("@/services/db/prisma", () => ({
  prisma: {
    userStylePreference: {
      findUnique: mockFindUnique,
      upsert:     mockUpsert,
    },
  },
}));

vi.mock("ioredis", () => ({
  default: function MockRedis() {
    return { get: mockGet, setex: mockSetex, del: mockDel };
  },
}));

import { getUserPreferences, updatePreferencesFromAction } from "@/services/user/userStyleMemory";

describe("getUserPreferences", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns null when no DB record and no cache", async () => {
    mockGet.mockResolvedValue(null);
    mockFindUnique.mockResolvedValue(null);

    const result = await getUserPreferences("user-123");
    expect(result).toBeNull();
  });

  it("returns preferences from cache when available", async () => {
    const cached = {
      preferredStyles: ["cinematic"],
      preferredPacing: "slow",
      preferredColorTone: "warm",
      preferredMusicStyle: "chill",
    };
    mockGet.mockResolvedValue(JSON.stringify(cached));

    const result = await getUserPreferences("user-123");
    expect(result).toEqual(cached);
    expect(mockFindUnique).not.toHaveBeenCalled();
  });

  it("falls through to DB on cache miss and warms cache", async () => {
    mockGet.mockResolvedValue(null);
    mockFindUnique.mockResolvedValue({
      userId: "user-123",
      styleFrequency: { cinematic: 3, hype: 1 },
      pacingFrequency: { slow: 2 },
      colorFrequency: { warm: 1 },
      musicFrequency: { chill: 4 },
    });
    mockSetex.mockResolvedValue("OK");

    const result = await getUserPreferences("user-123");

    expect(result).not.toBeNull();
    expect(result?.preferredStyles[0]).toBe("cinematic");
    expect(result?.preferredPacing).toBe("slow");
    expect(result?.preferredMusicStyle).toBe("chill");
    expect(mockSetex).toHaveBeenCalledOnce();
  });

  it("returns null gracefully when Redis throws", async () => {
    mockGet.mockRejectedValue(new Error("Redis down"));
    mockFindUnique.mockResolvedValue(null);

    const result = await getUserPreferences("user-123");
    expect(result).toBeNull();
  });
});

describe("updatePreferencesFromAction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFindUnique.mockResolvedValue(null);
    mockUpsert.mockResolvedValue({});
    mockDel.mockResolvedValue(1);
  });

  it("template_select increments style, pacing, color, music frequencies", async () => {
    await updatePreferencesFromAction("user-1", {
      type: "template_select",
      style: "cinematic",
      pacing: "slow",
      colorTone: "warm",
      musicStyle: "chill",
    });

    expect(mockUpsert).toHaveBeenCalledOnce();
    const { create } = mockUpsert.mock.calls[0][0];
    expect(create.styleFrequency.cinematic).toBe(1);
    expect(create.pacingFrequency.slow).toBe(1);
    expect(create.colorFrequency.warm).toBe(1);
    expect(create.musicFrequency.chill).toBe(1);
    expect(create.totalJobs).toBe(1);
  });

  it("viral_mode:on increments viralModeUsages and biases hype/energetic", async () => {
    await updatePreferencesFromAction("user-1", { type: "viral_mode", on: true });

    const { create } = mockUpsert.mock.calls[0][0];
    expect(create.viralModeUsages).toBe(1);
    expect(create.styleFrequency.hype).toBe(0.5);
    expect(create.styleFrequency.energetic).toBe(0.5);
    expect(create.pacingFrequency.fast).toBe(1);
    expect(create.colorFrequency.high_contrast).toBe(1);
    expect(create.totalJobs).toBe(1);
  });

  it("viral_mode:off does not change counters", async () => {
    await updatePreferencesFromAction("user-1", { type: "viral_mode", on: false });

    const { create } = mockUpsert.mock.calls[0][0];
    expect(create.viralModeUsages).toBe(0);
    expect(create.totalJobs).toBe(0);
  });

  it("regenerate increments regenerationCount only", async () => {
    await updatePreferencesFromAction("user-1", { type: "regenerate" });

    const { create } = mockUpsert.mock.calls[0][0];
    expect(create.regenerationCount).toBe(1);
    expect(create.totalJobs).toBe(0);
  });

  it("caption_edit increments captionEditCount only", async () => {
    await updatePreferencesFromAction("user-1", { type: "caption_edit" });

    const { create } = mockUpsert.mock.calls[0][0];
    expect(create.captionEditCount).toBe(1);
    expect(create.totalJobs).toBe(0);
  });

  it("accumulates on top of existing record frequencies", async () => {
    mockFindUnique.mockResolvedValue({
      userId: "user-1",
      styleFrequency: { cinematic: 2 },
      pacingFrequency: {},
      colorFrequency: {},
      musicFrequency: {},
      viralModeUsages: 0,
      regenerationCount: 0,
      captionEditCount: 0,
      totalJobs: 2,
    });

    await updatePreferencesFromAction("user-1", { type: "template_select", style: "cinematic" });

    const { update } = mockUpsert.mock.calls[0][0];
    expect(update.styleFrequency.cinematic).toBe(3);
    expect(update.totalJobs).toBe(3);
  });

  it("invalidates Redis cache after write", async () => {
    await updatePreferencesFromAction("user-1", { type: "regenerate" });
    expect(mockDel).toHaveBeenCalledWith("user_prefs:user-1");
  });
});
