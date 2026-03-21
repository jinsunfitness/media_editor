/**
 * All Zod schemas and inferred TypeScript types for the AI service layer.
 *
 * Two schemas per function:
 *   <Name>InputSchema  — validates what goes in  (caller's responsibility)
 *   <Name>OutputSchema — validates what comes back from Claude (AI response)
 *
 * Import schemas into service files for validation.
 * Import types into the pipeline and anywhere else that needs them.
 */

import { z } from "zod";

// ── Shared: user style preferences (optional on all AI inputs) ─────────────

export const UserPreferencesSchema = z.object({
  preferredStyles:    z.array(z.string()).optional(),
  preferredPacing:    z.string().optional(),
  preferredColorTone: z.string().optional(),
  preferredMusicStyle: z.string().optional(),
}).optional();

export type UserPreferencesInput = z.infer<typeof UserPreferencesSchema>;

// ── analyzeContent ─────────────────────────────────────────────────────────────

export const AnalyzeContentInputSchema = z.object({
  mediaUrl: z.string().url("mediaUrl must be a valid URL"),
  // Video URLs are passed as text context — Claude does not process video natively
  mediaType: z.enum(["image", "video"]).default("image"),
});

export const AnalyzeContentOutputSchema = z.object({
  content_type: z.string(),
  setting: z.string(),
  mood: z.string(),
  subject: z.string(),
  time_of_day: z.string(),
});

export type AnalyzeContentInput = z.infer<typeof AnalyzeContentInputSchema>;
export type ContentAnalysis = z.infer<typeof AnalyzeContentOutputSchema>;

// ── decideStyle ────────────────────────────────────────────────────────────────

export const DecideStyleInputSchema = z.object({
  // Accept any object — ContentAnalysis is already validated upstream
  analysis: z.record(z.unknown()),
  mode: z.enum(["normal", "viral"]).optional().default("normal"),
  userPreferences: UserPreferencesSchema,
});

export const DecideStyleOutputSchema = z.object({
  style: z.enum(["cinematic", "energetic", "aesthetic", "minimal", "vlog", "hype"]),
  pacing: z.enum(["slow", "medium", "fast"]),
  color_tone: z.enum(["warm", "cool", "neutral", "high_contrast"]),
  music_style: z.enum(["chill", "upbeat", "dramatic", "trendy"]),
  confidence: z.number().min(0).max(1),
  reason: z.string(),
});

export type DecideStyleInput = z.infer<typeof DecideStyleInputSchema>;
export type StyleDecision = z.infer<typeof DecideStyleOutputSchema>;

// ── generateEditPlan ───────────────────────────────────────────────────────────

export const GenerateEditPlanInputSchema = z.object({
  // Accept any object — StyleDecision is already validated upstream
  style: z.record(z.unknown()),
  mode: z.enum(["normal", "viral"]).optional().default("normal"),
  // Optional template context — biases the edit plan toward the template's identity
  templateHints: z
    .object({
      name:     z.string(),
      category: z.string(),
      tags:     z.array(z.string()),
    })
    .optional(),
  userPreferences: UserPreferencesSchema,
});

const ClipSegmentSchema = z.object({
  start: z.number().nonnegative(),
  end: z.number().positive(),
  type: z.enum(["intro", "main", "highlight", "ending"]),
});

const TextOverlaySchema = z.object({
  text: z.string(),
  start: z.number().nonnegative(),
  end: z.number().positive(),
});

export const GenerateEditPlanOutputSchema = z.object({
  clip_structure: z.array(ClipSegmentSchema).min(3).max(5),
  // Kept as z.string() — the renderers handle unknown values gracefully
  // (unknown transitions → treated as fade; unknown effects → ignored).
  // Using a strict enum here caused repeated failures whenever Claude invented
  // a new name (fade_out, dissolve, etc.).
  transitions: z.array(z.string().min(1)).min(1),
  effects: z.array(z.string().min(1)).min(1),
  text_overlays: z.array(TextOverlaySchema).max(3).default([]),
  camera_motion: z.enum(["static", "slow_zoom_in", "slow_zoom_out", "pan"]),
});

export type GenerateEditPlanInput = z.infer<typeof GenerateEditPlanInputSchema>;
export type EditPlan = z.infer<typeof GenerateEditPlanOutputSchema>;
export type ViralMode = "normal" | "viral";

// ── generateCaption ────────────────────────────────────────────────────────────

export const GenerateCaptionInputSchema = z.object({
  content_type: z.string(),
  mood: z.string(),
  style: z.string(),
  setting: z.string(),
  mode: z.enum(["normal", "viral"]).optional().default("normal"),
  userPreferences: UserPreferencesSchema,
});

export const GenerateCaptionOutputSchema = z.object({
  caption: z.string(),
  hashtags: z.array(z.string()).min(5).max(10),
  emojis: z.array(z.string()).max(3).default([]),
});

export type GenerateCaptionInput = z.infer<typeof GenerateCaptionInputSchema>;
export type Caption = z.infer<typeof GenerateCaptionOutputSchema>;

// ── refineCaption ──────────────────────────────────────────────────────────────

export const RefineCaptionInputSchema = z.object({
  caption: z.string().min(1, "Caption is required"),
  mode: z.enum(["normal", "viral"]).optional().default("normal"),
  userPreferences: UserPreferencesSchema,
});

export const RefineCaptionOutputSchema = z.object({
  caption: z.string(),
});

export type RefineCaptionInput = z.infer<typeof RefineCaptionInputSchema>;
export type RefinedCaption = z.infer<typeof RefineCaptionOutputSchema>;
