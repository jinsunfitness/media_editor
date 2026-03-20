/**
 * Style Library — maps AI-output style names to editor presets.
 *
 * Each preset is a JSON template that the rendering layer uses to
 * apply colors, transitions, effects, music, and text settings.
 *
 * Mapping:
 *   "cinematic"  → preset_01
 *   "energetic"  → preset_02
 *   "aesthetic"  → preset_03
 *   "minimal"    → preset_04
 *   "vlog"       → preset_05
 *   "hype"       → preset_06
 */

import type { StyleDecision } from "@/services/ai/schemas";

// ── Preset types ───────────────────────────────────────────────────────────────

export interface PresetPlatform {
  primary: string;
  aspect_ratio: string;
  resolution: string;
  fps: number;
  letterbox: boolean;
}

export interface PresetColorTone {
  lift?: number;
  pull?: number;
  gamma?: number;
  tint: string;
}

export interface PresetColor {
  lut: string;
  saturation: number;
  contrast: number;
  shadows: PresetColorTone;
  highlights: PresetColorTone;
  midtones: PresetColorTone;
  temperature: number;
  vignette: number;
}

export interface PresetTransitions {
  primary: string;
  secondary: string;
  duration_ms: number;
}

export interface PresetMusic {
  genre: string;
  bpm_range: [number, number];
  mood: string;
  sound_design: string;
  reference_tags: string[];
}

export interface PresetTypography {
  font_stack: string[];
  weight: string;
  size_scale: string;
  tracking: string;
  case: string;
  position: string;
  animation: string;
  color: string;
  opacity_background: number;
}

export interface PresetCamera {
  motion: string;
  speed_multiplier: number;
  stabilisation: boolean;
}

export interface PresetPacing {
  default: string;
  avg_clip_duration_s: number;
  cut_on_beat: boolean;
}

export interface StylePreset {
  id: string;
  name: string;
  style: string;
  platform: PresetPlatform;
  color: PresetColor;
  transitions: PresetTransitions;
  effects: string[];
  music: PresetMusic;
  typography: PresetTypography;
  camera: PresetCamera;
  pacing: PresetPacing;
}

// ── Style → Preset ID mapping ──────────────────────────────────────────────────

export type StyleName = StyleDecision["style"];

const STYLE_TO_PRESET_ID: Record<StyleName, string> = {
  cinematic: "preset_01",
  energetic: "preset_02",
  aesthetic: "preset_03",
  minimal:   "preset_04",
  vlog:      "preset_05",
  hype:      "preset_06",
};

// ── Preset registry ────────────────────────────────────────────────────────────
// Loaded once at module init — no async I/O at lookup time.

import preset01 from "./presets/preset_01_cinematic.json";
import preset02 from "./presets/preset_02_energetic.json";
import preset03 from "./presets/preset_03_aesthetic.json";
import preset04 from "./presets/preset_04_minimal.json";
import preset05 from "./presets/preset_05_vlog.json";
import preset06 from "./presets/preset_06_hype.json";

const PRESET_REGISTRY: Record<string, StylePreset> = {
  preset_01: preset01 as StylePreset,
  preset_02: preset02 as StylePreset,
  preset_03: preset03 as StylePreset,
  preset_04: preset04 as StylePreset,
  preset_05: preset05 as StylePreset,
  preset_06: preset06 as StylePreset,
};

// ── Public API ─────────────────────────────────────────────────────────────────

/**
 * Returns a preset by its ID (e.g. "preset_01"), or null if not found.
 * Used by the template pipeline path to look up a preset directly
 * without going through the style-name mapping.
 */
export function getPresetById(presetId: string): StylePreset | null {
  return PRESET_REGISTRY[presetId] ?? null;
}

/**
 * Returns the preset for the given AI-output style name.
 * Throws if the style name is not in the library (shouldn't happen
 * when the AI output is validated through StyleDecision schema).
 */
export function getPreset(style: StyleName): StylePreset {
  const presetId = STYLE_TO_PRESET_ID[style];
  const preset = PRESET_REGISTRY[presetId];
  if (!preset) {
    throw new Error(`No preset found for style "${style}" (id: ${presetId})`);
  }
  return preset;
}

/**
 * Returns the preset ID for a given style, without loading the full preset.
 * Useful for logging or referencing the preset by name.
 */
export function getPresetId(style: StyleName): string {
  return STYLE_TO_PRESET_ID[style];
}

/**
 * Resolves a full StylePreset from a StyleDecision produced by the AI pipeline.
 * Merges AI-determined pacing and color_tone on top of the base preset so that
 * per-request AI nuance overrides the template defaults.
 */
export function resolvePreset(decision: StyleDecision): StylePreset {
  const base = getPreset(decision.style);

  // AI pacing overrides the preset default
  const pacingDefault = decision.pacing ?? base.pacing.default;

  // AI color_tone nudges temperature and contrast on top of the base LUT
  const temperatureShift: Record<StyleDecision["color_tone"], number> = {
    warm:           15,
    cool:          -15,
    neutral:         0,
    high_contrast:   base.color.temperature,
  };
  const contrastBoost: Record<StyleDecision["color_tone"], number> = {
    warm:            0,
    cool:            0,
    neutral:        -5,
    high_contrast:  Math.max(0, 45 - base.color.contrast),
  };

  return {
    ...base,
    pacing: {
      ...base.pacing,
      default: pacingDefault,
    },
    color: {
      ...base.color,
      temperature: base.color.temperature + temperatureShift[decision.color_tone],
      contrast:    base.color.contrast    + contrastBoost[decision.color_tone],
    },
  };
}

/**
 * Lists all registered presets. Useful for a style picker UI.
 */
export function listPresets(): StylePreset[] {
  return Object.values(PRESET_REGISTRY);
}
