/**
 * Unit tests for services/render/imageRenderer.ts
 *
 * Focuses on the fetchImage URL-routing fix:
 *   - http://localhost:... → reads from disk (no fetch)
 *   - http://127.0.0.1:... → reads from disk (no fetch)
 *   - https://...          → uses fetch (no readFile)
 *   - /relative/path       → reads from disk (no fetch)
 *   - file:///path         → reads from disk (no fetch)
 *
 * The full sharp pipeline is stubbed out so we only exercise the fetching logic.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Hoisted mocks (must exist before vi.mock factories run) ───────────────────

const mocks = vi.hoisted(() => {
  // Chainable sharp mock: every method returns the same object and toBuffer
  // resolves with a minimal buffer.
  const sharpInstance = {
    metadata:  vi.fn(),
    extract:   vi.fn(),
    resize:    vi.fn(),
    extend:    vi.fn(),
    linear:    vi.fn(),
    modulate:  vi.fn(),
    gamma:     vi.fn(),
    recomb:    vi.fn(),
    sharpen:   vi.fn(),
    blur:      vi.fn(),
    composite: vi.fn(),
    ensureAlpha: vi.fn(),
    flatten:   vi.fn(),
    jpeg:      vi.fn(),
    toBuffer:  vi.fn(),
  };
  // Make every method return the instance for chaining.
  for (const key of Object.keys(sharpInstance) as Array<keyof typeof sharpInstance>) {
    if (key !== "metadata" && key !== "toBuffer") {
      (sharpInstance[key] as ReturnType<typeof vi.fn>).mockReturnValue(sharpInstance);
    }
  }

  return {
    sharpFn: vi.fn(() => sharpInstance),
    sharpInstance,
    readFile: vi.fn(),
    writeFile: vi.fn(),
    mkdir: vi.fn(),
    fetchFn: vi.fn(),
  };
});

// ── Module mocks ──────────────────────────────────────────────────────────────

vi.mock("sharp", () => ({
  default: mocks.sharpFn,
}));

vi.mock("fs/promises", () => ({
  readFile:  mocks.readFile,
  writeFile: mocks.writeFile,
  mkdir:     mocks.mkdir,
}));

// Mock the dynamic import("fs/promises") inside fetchImage
vi.mock("fs/promises", async () => ({
  readFile:  mocks.readFile,
  writeFile: mocks.writeFile,
  mkdir:     mocks.mkdir,
}));

// ── Fixtures ──────────────────────────────────────────────────────────────────

import type { StylePreset } from "@/services/styles/styleLibrary";
import type { EditPlan } from "@/services/ai/schemas";

const IMAGE_BUF = Buffer.from("fake-image-bytes");
const ENCODED_BUF = Buffer.from("fake-jpeg-bytes");

/** Minimal StylePreset — only the fields the renderer actually reads */
const PRESET: StylePreset = {
  id: "test",
  name: "Test",
  style: "minimal",
  platform: {
    primary: "test",
    aspect_ratio: "1:1",
    resolution: "1080x1080",
    fps: 30,
    letterbox: false,
  },
  color: {
    lut: "none",
    saturation: 0,
    contrast: 0,
    temperature: 0,
    vignette: 0,
    shadows:    { tint: "none" },
    highlights: { tint: "none" },
    midtones:   { tint: "none" },
  },
  transitions: { primary: "cut", secondary: "cut", duration_ms: 0 },
  effects: [],
  music: { genre: "none", bpm_range: [0, 0], mood: "none", sound_design: "none", reference_tags: [] },
  typography: {
    font_stack: [],
    weight: "400",
    size_scale: "1",
    tracking: "0",
    case: "none",
    position: "none",
    animation: "none",
    color: "#fff",
    opacity_background: 0,
  },
  camera: { motion: "static", speed_multiplier: 1, stabilisation: false },
  pacing: { default: "normal", avg_clip_duration_s: 3, cut_on_beat: false },
};

/** Minimal EditPlan — static motion, no effects */
const EDIT_PLAN: EditPlan = {
  clip_structure: [],
  transitions: ["cut"],
  effects: [],
  text_overlays: [],
  camera_motion: "static",
};

// ── Helpers ───────────────────────────────────────────────────────────────────

function setupSharpForRender() {
  // metadata() returns dims — called twice (after crop, after motion)
  mocks.sharpInstance.metadata.mockResolvedValue({ width: 100, height: 100 });
  // toBuffer() returns a fake buffer for each pipeline step
  mocks.sharpInstance.toBuffer.mockResolvedValue(IMAGE_BUF);
  // The final jpeg + toBuffer returns the "encoded" buffer
  mocks.sharpInstance.jpeg.mockReturnValue(mocks.sharpInstance);
  // mkdir and writeFile succeed silently
  mocks.mkdir.mockResolvedValue(undefined);
  mocks.writeFile.mockResolvedValue(undefined);
}

// ── Import the module under test ──────────────────────────────────────────────

import { renderImage } from "@/services/render/imageRenderer";

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("imageRenderer — fetchImage URL routing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setupSharpForRender();
    // readFile returns a fake image buffer by default
    mocks.readFile.mockResolvedValue(IMAGE_BUF);
    // fetch is not used by default; override per-test when needed
    vi.stubGlobal("fetch", mocks.fetchFn);
  });

  it("reads from disk for http://localhost URL (no fetch)", async () => {
    const url = "http://localhost:3000/uploads/photo.jpg";

    await renderImage({ imageUrl: url, editPlan: EDIT_PLAN, preset: PRESET });

    // readFile should have been called with a disk path derived from the URL pathname
    expect(mocks.readFile).toHaveBeenCalledWith(
      expect.stringContaining("uploads/photo.jpg"),
    );
    expect(mocks.fetchFn).not.toHaveBeenCalled();
  });

  it("reads from disk for http://127.0.0.1 URL (no fetch)", async () => {
    const url = "http://127.0.0.1:3000/uploads/another.jpg";

    await renderImage({ imageUrl: url, editPlan: EDIT_PLAN, preset: PRESET });

    expect(mocks.readFile).toHaveBeenCalledWith(
      expect.stringContaining("uploads/another.jpg"),
    );
    expect(mocks.fetchFn).not.toHaveBeenCalled();
  });

  it("uses fetch for https:// URLs (no readFile)", async () => {
    const url = "https://cdn.example.com/image.jpg";

    const fakeResponse = {
      ok: true,
      arrayBuffer: vi.fn().mockResolvedValue(IMAGE_BUF.buffer),
    };
    mocks.fetchFn.mockResolvedValue(fakeResponse);

    await renderImage({ imageUrl: url, editPlan: EDIT_PLAN, preset: PRESET });

    expect(mocks.fetchFn).toHaveBeenCalledWith(url);
    expect(mocks.readFile).not.toHaveBeenCalled();
  });

  it("reads from disk for /relative/path URLs (no fetch)", async () => {
    const url = "/uploads/local.jpg";

    await renderImage({ imageUrl: url, editPlan: EDIT_PLAN, preset: PRESET });

    expect(mocks.readFile).toHaveBeenCalledWith(
      expect.stringContaining("local.jpg"),
    );
    expect(mocks.fetchFn).not.toHaveBeenCalled();
  });

  it("reads from disk for file:// URLs (no fetch)", async () => {
    const url = "file:///tmp/test-image.jpg";

    await renderImage({ imageUrl: url, editPlan: EDIT_PLAN, preset: PRESET });

    expect(mocks.readFile).toHaveBeenCalledWith("/tmp/test-image.jpg");
    expect(mocks.fetchFn).not.toHaveBeenCalled();
  });

  it("throws when fetch returns a non-ok response", async () => {
    const url = "https://cdn.example.com/missing.jpg";

    mocks.fetchFn.mockResolvedValue({ ok: false, status: 404, statusText: "Not Found" });

    await expect(
      renderImage({ imageUrl: url, editPlan: EDIT_PLAN, preset: PRESET }),
    ).rejects.toThrow("Failed to fetch image: 404 Not Found");
  });
});

describe("imageRenderer — gamma clamp (sharp requires [1.0, 3.0])", () => {
  // sharp.gamma() throws "Expected number between 1.0 and 3.0" for values outside that
  // range. Production failure: preset_02 has shadows.lift = -10 → gamma = 0.85.

  beforeEach(() => {
    vi.clearAllMocks();
    setupSharpForRender();
    mocks.readFile.mockResolvedValue(IMAGE_BUF);
    vi.stubGlobal("fetch", mocks.fetchFn);
  });

  function presetWithLift(lift: number) {
    return {
      ...PRESET,
      color: { ...PRESET.color, shadows: { tint: "none" as const, lift } },
      effects: ["color_grade"] as string[],
    };
  }

  it("clamps negative shadows.lift to gamma 1.0 so sharp does not throw", async () => {
    await renderImage({
      imageUrl: "http://localhost:3000/uploads/x.jpg",
      editPlan: { ...EDIT_PLAN, effects: ["color_grade"] },
      preset: presetWithLift(-10),
    });
    // gamma must be called with a value >= 1.0
    const gammaArg = mocks.sharpInstance.gamma.mock.calls[0]?.[0] as number;
    expect(gammaArg).toBeGreaterThanOrEqual(1.0);
  });

  it("clamps large positive shadows.lift to gamma 3.0", async () => {
    await renderImage({
      imageUrl: "http://localhost:3000/uploads/x.jpg",
      editPlan: { ...EDIT_PLAN, effects: ["color_grade"] },
      preset: presetWithLift(999),
    });
    const gammaArg = mocks.sharpInstance.gamma.mock.calls[0]?.[0] as number;
    expect(gammaArg).toBeLessThanOrEqual(3.0);
  });

  it("passes gamma 1.0 when shadows.lift is zero (identity — no shadow adjustment)", async () => {
    await renderImage({
      imageUrl: "http://localhost:3000/uploads/x.jpg",
      editPlan: { ...EDIT_PLAN, effects: ["color_grade"] },
      preset: presetWithLift(0),
    });
    const gammaArg = mocks.sharpInstance.gamma.mock.calls[0]?.[0] as number;
    expect(gammaArg).toBeCloseTo(1.0);
  });
});
