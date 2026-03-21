/**
 * Unit tests for viralModeLogger.
 * Redis is mocked — tests verify counter logic and metrics math.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// vi.hoisted ensures these are available when vi.mock factories run (which are hoisted)
const { mockIncr, mockGet } = vi.hoisted(() => ({
  mockIncr: vi.fn(),
  mockGet:  vi.fn(),
}));

vi.mock("ioredis", () => ({
  default: function MockRedis() {
    return { incr: mockIncr, get: mockGet };
  },
}));

import {
  recordViralModeStart,
  recordViralModeSuccess,
  recordViralModeFailure,
  getViralModeMetrics,
} from "@/services/observability/viralModeLogger";

describe("viralModeLogger — counter writes", () => {
  beforeEach(() => vi.clearAllMocks());

  it("recordViralModeStart increments total key", async () => {
    mockIncr.mockResolvedValue(1);
    await recordViralModeStart();
    expect(mockIncr).toHaveBeenCalledWith("viral_mode:jobs_total");
  });

  it("recordViralModeSuccess increments success key", async () => {
    mockIncr.mockResolvedValue(1);
    await recordViralModeSuccess();
    expect(mockIncr).toHaveBeenCalledWith("viral_mode:jobs_success");
  });

  it("recordViralModeFailure increments failed key", async () => {
    mockIncr.mockResolvedValue(1);
    await recordViralModeFailure();
    expect(mockIncr).toHaveBeenCalledWith("viral_mode:jobs_failed");
  });

  it("does not throw when Redis is unavailable", async () => {
    mockIncr.mockRejectedValue(new Error("Redis down"));
    await expect(recordViralModeStart()).resolves.not.toThrow();
  });
});

describe("getViralModeMetrics — math", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns correct metrics when all counters have values", async () => {
    mockGet.mockImplementation((key: string) => {
      if (key === "viral_mode:jobs_total")   return Promise.resolve("10");
      if (key === "viral_mode:jobs_success") return Promise.resolve("7");
      if (key === "viral_mode:jobs_failed")  return Promise.resolve("2");
      return Promise.resolve(null);
    });

    const metrics = await getViralModeMetrics();
    expect(metrics.total).toBe(10);
    expect(metrics.success).toBe(7);
    expect(metrics.failed).toBe(2);
    expect(metrics.pending).toBe(1); // 10 - 7 - 2
    expect(metrics.successRate).toBe(70); // 7/10 * 100
  });

  it("returns zeros when counters are null", async () => {
    mockGet.mockResolvedValue(null);
    const metrics = await getViralModeMetrics();
    expect(metrics).toEqual({ total: 0, success: 0, failed: 0, pending: 0, successRate: 0 });
  });

  it("returns successRate 0 when total is 0 (avoids divide-by-zero)", async () => {
    mockGet.mockResolvedValue("0");
    const metrics = await getViralModeMetrics();
    expect(metrics.successRate).toBe(0);
  });

  it("returns zeros when Redis throws", async () => {
    mockGet.mockRejectedValue(new Error("Redis unavailable"));
    const metrics = await getViralModeMetrics();
    expect(metrics).toEqual({ total: 0, success: 0, failed: 0, pending: 0, successRate: 0 });
  });
});
