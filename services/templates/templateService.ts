/**
 * Template service — all database access for templates goes through here.
 *
 * Three public functions:
 *   listTemplates(filters)          — paginated list for the marketplace
 *   getTemplateById(id)             — single template, returns null if not found
 *   resolveTemplateToPreset(id)     — template + resolved StylePreset for the pipeline
 *
 * Also exports:
 *   templateToStyleDecision         — builds a synthetic StyleDecision from a template
 *                                     so the pipeline can skip the decideStyle AI call
 */

import type { Template } from "@prisma/client";
import { prisma } from "@/services/db/prisma";
import { getPresetById } from "@/services/styles/styleLibrary";
import type { StylePreset } from "@/services/styles/styleLibrary";
import type { StyleDecision } from "@/services/ai/schemas";

export type { Template };

// ── Filters ────────────────────────────────────────────────────────────────────

export interface TemplateFilters {
  category?: string;
  style?: string;
  isPaid?: boolean;
}

// ── List ───────────────────────────────────────────────────────────────────────

/**
 * Returns all public templates, sorted by popularity.
 * Supports optional filtering by category and style.
 */
export async function listTemplates(
  filters: TemplateFilters = {}
): Promise<Template[]> {
  return prisma.template.findMany({
    where: {
      isPublic: true,
      ...(filters.category ? { category: filters.category } : {}),
      ...(filters.style    ? { style: filters.style as Template["style"] } : {}),
      ...(filters.isPaid !== undefined ? { isPaid: filters.isPaid } : {}),
    },
    orderBy: { usageCount: "desc" },
  });
}

/**
 * Returns the unique set of categories across all public templates.
 * Useful for building the category filter UI.
 */
export async function listCategories(): Promise<string[]> {
  const rows = await prisma.template.findMany({
    where: { isPublic: true },
    select: { category: true },
    distinct: ["category"],
    orderBy: { category: "asc" },
  });
  return rows.map((r) => r.category);
}

// ── Single ─────────────────────────────────────────────────────────────────────

export async function getTemplateById(id: string): Promise<Template | null> {
  return prisma.template.findUnique({ where: { id } });
}

// ── Pipeline helpers ───────────────────────────────────────────────────────────

export interface ResolvedTemplate {
  template: Template;
  preset: StylePreset;
}

/**
 * Resolves a templateId to both the Template record and its StylePreset.
 * Used by the pipeline to bypass AI style decisions when a template is selected.
 */
export async function resolveTemplateToPreset(
  templateId: string
): Promise<ResolvedTemplate> {
  const template = await getTemplateById(templateId);
  if (!template) {
    throw new Error(`Template not found: ${templateId}`);
  }

  const preset = getPresetById(template.presetId);
  if (!preset) {
    throw new Error(
      `Preset "${template.presetId}" referenced by template "${template.id}" not found in style library`
    );
  }

  // Increment usage count asynchronously — don't await, not critical path
  prisma.template
    .update({ where: { id: templateId }, data: { usageCount: { increment: 1 } } })
    .catch(() => {
      // Non-fatal — usage tracking failure should never block the pipeline
    });

  return { template, preset };
}

/**
 * Constructs a synthetic StyleDecision from a template so the pipeline can
 * skip the `decideStyle` AI call entirely when a template is selected.
 *
 * Pacing is derived from the preset's default pacing value.
 * Color tone and music style are mapped per-style — these match the creative
 * intent of each preset without requiring an AI round-trip.
 */
export function templateToStyleDecision(
  template: Pick<Template, "name" | "style">,
  preset: StylePreset
): StyleDecision {
  const colorToneMap: Record<string, StyleDecision["color_tone"]> = {
    cinematic:  "cool",
    energetic:  "high_contrast",
    aesthetic:  "warm",
    minimal:    "neutral",
    vlog:       "warm",
    hype:       "high_contrast",
  };

  const musicStyleMap: Record<string, StyleDecision["music_style"]> = {
    cinematic:  "dramatic",
    energetic:  "upbeat",
    aesthetic:  "chill",
    minimal:    "chill",
    vlog:       "upbeat",
    hype:       "trendy",
  };

  const pacing = preset.pacing.default as StyleDecision["pacing"];

  return {
    style:       template.style as StyleDecision["style"],
    pacing,
    color_tone:  colorToneMap[template.style]  ?? "neutral",
    music_style: musicStyleMap[template.style] ?? "upbeat",
    confidence:  1.0,
    reason:      `Template "${template.name}" selected`,
  };
}
