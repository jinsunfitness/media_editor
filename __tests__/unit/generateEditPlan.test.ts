/**
 * Unit tests for services/ai/generateEditPlan.ts
 *
 * Covers the three recurring "Render unavailable" failure modes:
 *  1. Claude returns JSON with inline comments (// ...) — safeParseJSON crashes
 *  2. Claude returns unrecognised transition names — Zod schema rejects
 *  3. Claude appends prose after the JSON — greedy regex fallback fails
 *
 * The Anthropic client is fully mocked so no network calls are made.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Hoisted mocks ─────────────────────────────────────────────────────────────

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
}));

vi.mock("@/services/ai/client", () => ({
  anthropic: { messages: { create: mocks.create } },
  DEFAULT_MODEL: "claude-test",
}));

// ── Import after mocks ────────────────────────────────────────────────────────

import { generateEditPlan } from "@/services/ai/generateEditPlan";

// ── Fixtures ──────────────────────────────────────────────────────────────────

const STYLE_INPUT = {
  style: { style: "hype", pacing: "fast", color_tone: "high_contrast", music_style: "upbeat" },
  mode: "normal" as const,
};

/** Minimal valid edit plan JSON string */
const VALID_EDIT_PLAN_JSON = JSON.stringify({
  clip_structure: [
    { start: 0,  end: 1.5, type: "intro" },
    { start: 1.5, end: 8,  type: "main" },
    { start: 8,  end: 12,  type: "highlight" },
    { start: 12, end: 15,  type: "ending" },
  ],
  transitions: ["cut", "fade"],
  effects: ["color_grade", "sharpen"],
  text_overlays: [],
  camera_motion: "static",
});

function makeApiResponse(text: string) {
  return {
    content: [{ type: "text", text }],
    stop_reason: "end_turn",
  };
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("generateEditPlan — JSON comment in response (root cause of Render unavailable)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("throws when Claude returns JSON with inline // comments", async () => {
    // This is exactly what broke in production: the prompt example contained
    // a // comment and Claude echoed it back, making the JSON unparseable.
    const jsonWithComment = `{
  "clip_structure": [
    { "start": 0, "end": 1.5, "type": "intro" },
    { "start": 1.5, "end": 8, "type": "main" },
    { "start": 8, "end": 12, "type": "highlight" },
    { "start": 12, "end": 15, "type": "ending" }
  ],
  "transitions": ["cut", "fade"],   // allowed: "cut" | "fade" | "zoom"
  "effects": ["color_grade", "sharpen"],
  "text_overlays": [],
  "camera_motion": "static"
}`;
    mocks.create.mockResolvedValue(makeApiResponse(jsonWithComment));

    await expect(generateEditPlan(STYLE_INPUT)).rejects.toThrow();
  });

  it("succeeds when Claude returns clean JSON without comments", async () => {
    mocks.create.mockResolvedValue(makeApiResponse(VALID_EDIT_PLAN_JSON));

    const result = await generateEditPlan(STYLE_INPUT);

    expect(result.transitions).toEqual(["cut", "fade"]);
    expect(result.effects).toContain("color_grade");
    expect(result.clip_structure).toHaveLength(4);
  });
});

describe("generateEditPlan — clip_structure and text_overlays array lengths", () => {
  // Schema previously had max(5) on clip_structure and max(3) on text_overlays.
  // Claude violated both in production (job 15). Removed the upper bounds since
  // the renderers handle any number of segments/overlays.
  beforeEach(() => vi.clearAllMocks());

  it("accepts clip_structure with more than 5 segments", async () => {
    const json = JSON.stringify({
      ...JSON.parse(VALID_EDIT_PLAN_JSON),
      clip_structure: [
        { start: 0,    end: 1.5, type: "intro" },
        { start: 1.5,  end: 5,   type: "main" },
        { start: 5,    end: 9,   type: "main" },
        { start: 9,    end: 13,  type: "highlight" },
        { start: 13,   end: 17,  type: "main" },
        { start: 17,   end: 20,  type: "ending" },
      ],
    });
    mocks.create.mockResolvedValue(makeApiResponse(json));

    const result = await generateEditPlan(STYLE_INPUT);
    expect(result.clip_structure).toHaveLength(6);
  });

  it("accepts text_overlays with more than 3 entries", async () => {
    const json = JSON.stringify({
      ...JSON.parse(VALID_EDIT_PLAN_JSON),
      text_overlays: [
        { text: "one",   start: 0, end: 1 },
        { text: "two",   start: 2, end: 3 },
        { text: "three", start: 4, end: 5 },
        { text: "four",  start: 6, end: 7 },
      ],
    });
    mocks.create.mockResolvedValue(makeApiResponse(json));

    const result = await generateEditPlan(STYLE_INPUT);
    expect(result.text_overlays).toHaveLength(4);
  });
});

describe("generateEditPlan — transition values (schema accepts any string)", () => {
  // transitions is z.string() — the renderers handle unknown values gracefully.
  // Tests verify the schema passes through whatever Claude returns.
  beforeEach(() => vi.clearAllMocks());

  it("accepts all standard transition values", async () => {
    for (const transition of ["cut", "fade", "zoom", "hard_cut", "whip_pan", "fade_to_black"]) {
      const json = JSON.stringify({
        ...JSON.parse(VALID_EDIT_PLAN_JSON),
        transitions: [transition],
      });
      mocks.create.mockResolvedValue(makeApiResponse(json));

      const result = await generateEditPlan(STYLE_INPUT);
      expect(result.transitions).toContain(transition);
    }
  });

  it("accepts fade_out and other novel Claude-invented transition names", async () => {
    // These values kept causing schema rejections before the enum was loosened.
    for (const transition of ["fade_out", "dissolve", "wipe", "flash"]) {
      const json = JSON.stringify({
        ...JSON.parse(VALID_EDIT_PLAN_JSON),
        transitions: [transition],
      });
      mocks.create.mockResolvedValue(makeApiResponse(json));

      const result = await generateEditPlan(STYLE_INPUT);
      expect(result.transitions).toContain(transition);
    }
  });

  it("throws when transitions array is empty", async () => {
    const json = JSON.stringify({
      ...JSON.parse(VALID_EDIT_PLAN_JSON),
      transitions: [],
    });
    mocks.create.mockResolvedValue(makeApiResponse(json));

    await expect(generateEditPlan(STYLE_INPUT)).rejects.toThrow(/schema/i);
  });
});

describe("generateEditPlan — trailing text after JSON", () => {
  beforeEach(() => vi.clearAllMocks());

  it("succeeds when Claude appends explanation prose after the JSON", async () => {
    const withTrailingProse =
      VALID_EDIT_PLAN_JSON +
      "\n\nNote: I kept all clips under 2s for fast pacing.";
    mocks.create.mockResolvedValue(makeApiResponse(withTrailingProse));

    const result = await generateEditPlan(STYLE_INPUT);
    expect(result.transitions).toEqual(["cut", "fade"]);
  });

  it("succeeds when trailing prose contains braces", async () => {
    const withBracesInTrailingText =
      VALID_EDIT_PLAN_JSON +
      "\n\nNote: used {fast} cuts for impact.";
    mocks.create.mockResolvedValue(makeApiResponse(withBracesInTrailingText));

    const result = await generateEditPlan(STYLE_INPUT);
    expect(result.camera_motion).toBe("static");
  });
});

describe("generateEditPlan — JSON wrapped in markdown fences", () => {
  beforeEach(() => vi.clearAllMocks());

  it("parses JSON inside ```json fences", async () => {
    const fenced = `\`\`\`json\n${VALID_EDIT_PLAN_JSON}\n\`\`\``;
    mocks.create.mockResolvedValue(makeApiResponse(fenced));

    const result = await generateEditPlan(STYLE_INPUT);
    expect(result.camera_motion).toBe("static");
  });

  it("parses JSON inside plain ``` fences", async () => {
    const fenced = `\`\`\`\n${VALID_EDIT_PLAN_JSON}\n\`\`\``;
    mocks.create.mockResolvedValue(makeApiResponse(fenced));

    const result = await generateEditPlan(STYLE_INPUT);
    expect(result.camera_motion).toBe("static");
  });
});
