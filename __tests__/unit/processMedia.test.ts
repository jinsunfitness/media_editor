/**
 * Unit tests for pipeline/processMedia.
 * All AI services, renderers and caches are mocked.
 * Tests verify orchestration logic — step ordering, skip flags, mode passing.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// vi.hoisted ensures these exist before vi.mock factories run
const mocks = vi.hoisted(() => ({
  analyzeContent:   vi.fn(),
  decideStyle:      vi.fn(),
  generateEditPlan: vi.fn(),
  generateCaption:  vi.fn(),
  refineCaption:    vi.fn(),
  renderImage:      vi.fn(),
  renderVideo:      vi.fn(),
  resolvePreset:    vi.fn(),
  resolveTemplateToPreset:  vi.fn(),
  templateToStyleDecision:  vi.fn(),
  getCachedAnalysis: vi.fn(),
  setCachedAnalysis: vi.fn(),
  getCachedStyle:    vi.fn(),
  setCachedStyle:    vi.fn(),
  recordViralModeSuccess: vi.fn(),
  recordViralModeFailure: vi.fn(),
}));

vi.mock("@/services/ai/analyzeContent",  () => ({ analyzeContent: mocks.analyzeContent }));
vi.mock("@/services/ai/decideStyle",     () => ({ decideStyle: mocks.decideStyle }));
vi.mock("@/services/ai/generateEditPlan",() => ({ generateEditPlan: mocks.generateEditPlan }));
vi.mock("@/services/ai/generateCaption", () => ({ generateCaption: mocks.generateCaption }));
vi.mock("@/services/ai/refineCaption",   () => ({ refineCaption: mocks.refineCaption }));
vi.mock("@/services/render/imageRenderer", () => ({ renderImage: mocks.renderImage }));
vi.mock("@/services/render/videoRenderer", () => ({ renderVideo: mocks.renderVideo }));
vi.mock("@/services/styles/styleLibrary",  () => ({ resolvePreset: mocks.resolvePreset }));
vi.mock("@/services/templates/templateService", () => ({
  resolveTemplateToPreset:  mocks.resolveTemplateToPreset,
  templateToStyleDecision:  mocks.templateToStyleDecision,
}));
vi.mock("@/services/cache/analysisCache", () => ({
  getCachedAnalysis: mocks.getCachedAnalysis,
  setCachedAnalysis: mocks.setCachedAnalysis,
  getCachedStyle:    mocks.getCachedStyle,
  setCachedStyle:    mocks.setCachedStyle,
}));
vi.mock("@/services/observability/viralModeLogger", () => ({
  recordViralModeSuccess: mocks.recordViralModeSuccess,
  recordViralModeFailure: mocks.recordViralModeFailure,
}));

import { processMedia } from "@/pipeline/processMedia";

// ── Fixtures ──────────────────────────────────────────────────────────────────

const ANALYSIS = {
  content_type: "gym workout",
  setting: "crowded gym floor",
  mood: "high-energy",
  subject: "athlete",
  time_of_day: "artificial indoor light",
};

const STYLE = {
  style: "energetic",
  pacing: "fast",
  color_tone: "high_contrast",
  music_style: "upbeat",
  confidence: 0.9,
  reason: "High-energy gym content",
};

const PRESET = { id: "preset-1", name: "Energetic" };

const EDIT_PLAN = {
  clip_structure: [
    { start: 0, end: 2, type: "intro" },
    { start: 2, end: 5, type: "main" },
    { start: 5, end: 8, type: "highlight" },
  ],
  transitions: ["cut"],
  effects: ["color_grade"],
  text_overlays: [],
  camera_motion: "static",
};

const CAPTION = {
  caption: "Beast mode activated 🔥",
  hashtags: ["#gym", "#workout", "#fitness", "#gains", "#grind"],
  emojis: ["🔥"],
};

const REFINED = { caption: "You won't believe what happened next 💀" };

const silentLogger = { info: vi.fn(), error: vi.fn() };

function setupHappyPath() {
  mocks.getCachedAnalysis.mockResolvedValue(null);
  mocks.setCachedAnalysis.mockResolvedValue(undefined);
  mocks.getCachedStyle.mockResolvedValue(null);
  mocks.setCachedStyle.mockResolvedValue(undefined);
  mocks.analyzeContent.mockResolvedValue(ANALYSIS);
  mocks.decideStyle.mockResolvedValue(STYLE);
  mocks.resolvePreset.mockReturnValue(PRESET);
  mocks.generateEditPlan.mockResolvedValue(EDIT_PLAN);
  mocks.generateCaption.mockResolvedValue(CAPTION);
  mocks.refineCaption.mockResolvedValue(REFINED);
  mocks.renderImage.mockResolvedValue({ url: "http://localhost:3000/output/result.jpg" });
  mocks.recordViralModeSuccess.mockResolvedValue(undefined);
  mocks.recordViralModeFailure.mockResolvedValue(undefined);
}

describe("processMedia — happy path", () => {
  beforeEach(() => { vi.clearAllMocks(); setupHappyPath(); });

  it("runs all six steps and returns full result", async () => {
    const result = await processMedia(
      { mediaUrl: "https://example.com/photo.jpg" },
      {},
      silentLogger
    );

    expect(mocks.analyzeContent).toHaveBeenCalledOnce();
    expect(mocks.decideStyle).toHaveBeenCalledOnce();
    expect(mocks.generateEditPlan).toHaveBeenCalledOnce();
    expect(mocks.renderImage).toHaveBeenCalledOnce();
    expect(mocks.generateCaption).toHaveBeenCalledOnce();
    expect(mocks.refineCaption).toHaveBeenCalledOnce();

    expect(result.analysis).toEqual(ANALYSIS);
    expect(result.style).toEqual(STYLE);
    expect(result.caption?.caption).toBe(REFINED.caption);
    expect(result.mediaUrl).toBe("http://localhost:3000/output/result.jpg");
  });

  it("passes mode to all AI steps", async () => {
    await processMedia(
      { mediaUrl: "https://example.com/photo.jpg", mode: "viral" },
      {},
      silentLogger
    );

    expect(mocks.decideStyle).toHaveBeenCalledWith(expect.objectContaining({ mode: "viral" }));
    expect(mocks.generateEditPlan).toHaveBeenCalledWith(expect.objectContaining({ mode: "viral" }));
    expect(mocks.generateCaption).toHaveBeenCalledWith(expect.objectContaining({ mode: "viral" }));
    expect(mocks.refineCaption).toHaveBeenCalledWith(expect.objectContaining({ mode: "viral" }));
  });

  it("uses renderVideo for video mediaType", async () => {
    mocks.renderVideo.mockResolvedValue({ url: "http://localhost:3000/output/result.mp4" });

    const result = await processMedia(
      { mediaUrl: "https://example.com/clip.mp4", mediaType: "video" },
      {},
      silentLogger
    );

    expect(mocks.renderImage).not.toHaveBeenCalled();
    expect(mocks.renderVideo).toHaveBeenCalledOnce();
    expect(result.mediaUrl).toBe("http://localhost:3000/output/result.mp4");
  });

  it("returns analysis from cache without calling analyzeContent", async () => {
    mocks.getCachedAnalysis.mockResolvedValue(ANALYSIS);

    await processMedia({ mediaUrl: "https://example.com/photo.jpg" }, {}, silentLogger);

    expect(mocks.analyzeContent).not.toHaveBeenCalled();
    expect(mocks.decideStyle).toHaveBeenCalledOnce();
  });
});

describe("processMedia — skip flags", () => {
  beforeEach(() => { vi.clearAllMocks(); setupHappyPath(); });

  it("skipStyle skips decideStyle, generateEditPlan, render, and caption", async () => {
    const result = await processMedia(
      { mediaUrl: "https://example.com/photo.jpg" },
      { skipStyle: true },
      silentLogger
    );

    expect(mocks.decideStyle).not.toHaveBeenCalled();
    expect(mocks.generateEditPlan).not.toHaveBeenCalled();
    expect(mocks.renderImage).not.toHaveBeenCalled();
    expect(mocks.generateCaption).not.toHaveBeenCalled();
    expect(result.style).toBeNull();
    expect(result.mediaUrl).toBeNull();
    expect(result.caption).toBeNull();
  });

  it("skipCaption skips generateCaption and refineCaption", async () => {
    const result = await processMedia(
      { mediaUrl: "https://example.com/photo.jpg" },
      { skipCaption: true },
      silentLogger
    );

    expect(mocks.generateCaption).not.toHaveBeenCalled();
    expect(mocks.refineCaption).not.toHaveBeenCalled();
    expect(result.caption).toBeNull();
  });

  it("skipRefine skips refineCaption and keeps raw caption", async () => {
    const result = await processMedia(
      { mediaUrl: "https://example.com/photo.jpg" },
      { skipRefine: true },
      silentLogger
    );

    expect(mocks.refineCaption).not.toHaveBeenCalled();
    expect(result.caption?.caption).toBe(CAPTION.caption);
  });

  it("skipRender skips renderImage but still generates caption", async () => {
    const result = await processMedia(
      { mediaUrl: "https://example.com/photo.jpg" },
      { skipRender: true },
      silentLogger
    );

    expect(mocks.renderImage).not.toHaveBeenCalled();
    expect(result.mediaUrl).toBeNull();
    expect(result.caption).not.toBeNull();
  });
});

describe("processMedia — step failures are non-fatal", () => {
  beforeEach(() => { vi.clearAllMocks(); setupHappyPath(); });

  it("returns all nulls when analyzeContent fails", async () => {
    mocks.analyzeContent.mockRejectedValue(new Error("Claude API error"));

    const result = await processMedia(
      { mediaUrl: "https://example.com/photo.jpg" },
      {},
      silentLogger
    );

    expect(result.analysis).toBeNull();
    expect(result.style).toBeNull();
    expect(result.mediaUrl).toBeNull();
    expect(result.caption).toBeNull();
  });

  it("returns analysis but null downstream when decideStyle fails", async () => {
    mocks.decideStyle.mockRejectedValue(new Error("Style API error"));

    const result = await processMedia(
      { mediaUrl: "https://example.com/photo.jpg" },
      {},
      silentLogger
    );

    expect(result.analysis).toEqual(ANALYSIS);
    expect(result.style).toBeNull();
    expect(result.mediaUrl).toBeNull();
    expect(result.caption).toBeNull();
  });

  it("returns null mediaUrl but still caption when renderImage fails", async () => {
    mocks.renderImage.mockRejectedValue(new Error("Sharp rendering error"));

    const result = await processMedia(
      { mediaUrl: "https://example.com/photo.jpg" },
      {},
      silentLogger
    );

    expect(result.mediaUrl).toBeNull();
    expect(result.caption?.caption).toBe(REFINED.caption);
  });
});
