import { describe, it, expect } from "vitest";
import {
  AnalyzeContentInputSchema,
  AnalyzeContentOutputSchema,
  DecideStyleOutputSchema,
  GenerateEditPlanOutputSchema,
  GenerateCaptionOutputSchema,
  RefineCaptionInputSchema,
  RefineCaptionOutputSchema,
  UserPreferencesSchema,
} from "@/services/ai/schemas";

describe("AnalyzeContentInputSchema", () => {
  it("accepts valid image input", () => {
    const result = AnalyzeContentInputSchema.safeParse({
      mediaUrl: "https://example.com/photo.jpg",
      mediaType: "image",
    });
    expect(result.success).toBe(true);
  });

  it("defaults mediaType to image", () => {
    const result = AnalyzeContentInputSchema.safeParse({
      mediaUrl: "https://example.com/photo.jpg",
    });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.mediaType).toBe("image");
  });

  it("rejects non-URL mediaUrl", () => {
    const result = AnalyzeContentInputSchema.safeParse({
      mediaUrl: "/uploads/local.jpg",
    });
    expect(result.success).toBe(false);
  });

  it("accepts video type", () => {
    const result = AnalyzeContentInputSchema.safeParse({
      mediaUrl: "https://example.com/clip.mp4",
      mediaType: "video",
    });
    expect(result.success).toBe(true);
  });
});

describe("AnalyzeContentOutputSchema", () => {
  const valid = {
    content_type: "gym workout",
    setting: "crowded gym floor, blue fluorescent lighting",
    mood: "high-energy and competitive",
    subject: "athlete mid-lift",
    time_of_day: "artificial indoor light",
  };

  it("accepts a complete valid analysis", () => {
    expect(AnalyzeContentOutputSchema.safeParse(valid).success).toBe(true);
  });

  it("rejects missing fields", () => {
    const { mood: _omitted, ...partial } = valid;
    expect(AnalyzeContentOutputSchema.safeParse(partial).success).toBe(false);
  });
});

describe("DecideStyleOutputSchema", () => {
  const valid = {
    style: "cinematic",
    pacing: "slow",
    color_tone: "warm",
    music_style: "chill",
    confidence: 0.85,
    reason: "The footage has a slow, atmospheric quality.",
  };

  it("accepts valid style decision", () => {
    expect(DecideStyleOutputSchema.safeParse(valid).success).toBe(true);
  });

  it("rejects unknown style enum value", () => {
    const result = DecideStyleOutputSchema.safeParse({ ...valid, style: "disco" });
    expect(result.success).toBe(false);
  });

  it("rejects confidence > 1", () => {
    const result = DecideStyleOutputSchema.safeParse({ ...valid, confidence: 1.5 });
    expect(result.success).toBe(false);
  });

  it("rejects confidence < 0", () => {
    const result = DecideStyleOutputSchema.safeParse({ ...valid, confidence: -0.1 });
    expect(result.success).toBe(false);
  });

  it("accepts all valid style values", () => {
    const styles = ["cinematic", "energetic", "aesthetic", "minimal", "vlog", "hype"];
    for (const style of styles) {
      expect(DecideStyleOutputSchema.safeParse({ ...valid, style }).success).toBe(true);
    }
  });
});

describe("GenerateEditPlanOutputSchema", () => {
  const valid = {
    clip_structure: [
      { start: 0, end: 2, type: "intro" },
      { start: 2, end: 5, type: "main" },
      { start: 5, end: 8, type: "highlight" },
    ],
    transitions: ["cut", "fade"],
    effects: ["color_grade", "sharpen"],
    text_overlays: [],
    camera_motion: "static",
  };

  it("accepts valid edit plan", () => {
    expect(GenerateEditPlanOutputSchema.safeParse(valid).success).toBe(true);
  });

  it("rejects fewer than 2 clip segments", () => {
    const result = GenerateEditPlanOutputSchema.safeParse({
      ...valid,
      clip_structure: valid.clip_structure.slice(0, 1),
    });
    expect(result.success).toBe(false);
  });

  it("accepts more than 5 clip segments (Claude sometimes returns 6+)", () => {
    const result = GenerateEditPlanOutputSchema.safeParse({
      ...valid,
      clip_structure: [
        ...valid.clip_structure,
        { start: 8, end: 10, type: "ending" },
        { start: 10, end: 12, type: "main" },
        { start: 12, end: 14, type: "highlight" },
      ],
    });
    expect(result.success).toBe(true);
  });

  it("accepts more than 3 text overlays (Claude sometimes returns 4+)", () => {
    const result = GenerateEditPlanOutputSchema.safeParse({
      ...valid,
      text_overlays: [
        { text: "A", start: 0, end: 1 },
        { text: "B", start: 1, end: 2 },
        { text: "C", start: 2, end: 3 },
        { text: "D", start: 3, end: 4 },
      ],
    });
    expect(result.success).toBe(true);
  });

  it("defaults text_overlays to empty array", () => {
    const { text_overlays: _omitted, ...without } = valid;
    const result = GenerateEditPlanOutputSchema.safeParse(without);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.text_overlays).toEqual([]);
  });
});

describe("GenerateCaptionOutputSchema", () => {
  const valid = {
    caption: "Living for these golden hour moments 🌅",
    hashtags: ["#travel", "#photography", "#sunset", "#explore", "#vibes"],
    emojis: ["🌅", "✨"],
  };

  it("accepts valid caption", () => {
    expect(GenerateCaptionOutputSchema.safeParse(valid).success).toBe(true);
  });

  it("rejects fewer than 5 hashtags", () => {
    const result = GenerateCaptionOutputSchema.safeParse({
      ...valid,
      hashtags: ["#travel", "#photo"],
    });
    expect(result.success).toBe(false);
  });

  it("rejects more than 10 hashtags", () => {
    const result = GenerateCaptionOutputSchema.safeParse({
      ...valid,
      hashtags: Array.from({ length: 11 }, (_, i) => `#tag${i}`),
    });
    expect(result.success).toBe(false);
  });

  it("rejects more than 3 emojis", () => {
    const result = GenerateCaptionOutputSchema.safeParse({
      ...valid,
      emojis: ["🌅", "✨", "🔥", "💯"],
    });
    expect(result.success).toBe(false);
  });

  it("defaults emojis to empty array", () => {
    const { emojis: _omitted, ...without } = valid;
    const result = GenerateCaptionOutputSchema.safeParse(without);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.emojis).toEqual([]);
  });
});

describe("RefineCaptionInputSchema", () => {
  it("accepts caption with defaults", () => {
    const result = RefineCaptionInputSchema.safeParse({ caption: "Hello world" });
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.mode).toBe("normal");
  });

  it("rejects empty caption", () => {
    const result = RefineCaptionInputSchema.safeParse({ caption: "" });
    expect(result.success).toBe(false);
  });

  it("accepts viral mode", () => {
    const result = RefineCaptionInputSchema.safeParse({ caption: "Test", mode: "viral" });
    expect(result.success).toBe(true);
  });
});

describe("RefineCaptionOutputSchema", () => {
  it("accepts refined caption", () => {
    expect(RefineCaptionOutputSchema.safeParse({ caption: "Refined text" }).success).toBe(true);
  });

  it("rejects missing caption", () => {
    expect(RefineCaptionOutputSchema.safeParse({}).success).toBe(false);
  });
});

describe("UserPreferencesSchema", () => {
  it("accepts undefined (schema is optional)", () => {
    expect(UserPreferencesSchema.safeParse(undefined).success).toBe(true);
  });

  it("accepts partial preferences", () => {
    const result = UserPreferencesSchema.safeParse({ preferredPacing: "fast" });
    expect(result.success).toBe(true);
  });

  it("accepts full preferences", () => {
    const result = UserPreferencesSchema.safeParse({
      preferredStyles: ["cinematic", "hype"],
      preferredPacing: "fast",
      preferredColorTone: "high_contrast",
      preferredMusicStyle: "upbeat",
    });
    expect(result.success).toBe(true);
  });
});
