import { analyzeContent } from "@/services/ai/analyzeContent";
import { decideStyle } from "@/services/ai/decideStyle";
import { generateEditPlan } from "@/services/ai/generateEditPlan";
import { generateCaption } from "@/services/ai/generateCaption";
import { refineCaption } from "@/services/ai/refineCaption";
import type {
  ContentAnalysis,
  StyleDecision,
  EditPlan,
  Caption,
} from "@/services/ai/schemas";
import { resolvePreset, type StylePreset } from "@/services/styles/styleLibrary";
import {
  resolveTemplateToPreset,
  templateToStyleDecision,
} from "@/services/templates/templateService";
import {
  getCachedAnalysis,
  setCachedAnalysis,
  getCachedStyle,
  setCachedStyle,
} from "@/services/cache/analysisCache";
import { renderImage } from "@/services/render/imageRenderer";
import { renderVideo } from "@/services/render/videoRenderer";
import {
  recordViralModeSuccess,
  recordViralModeFailure,
} from "@/services/observability/viralModeLogger";
import type { InlineUserPreferences } from "@/services/queue/types";

// ── Logger ─────────────────────────────────────────────────────────────────────

interface Logger {
  info(message: string): void;
  error(message: string, error?: unknown): void;
}

const defaultLogger: Logger = {
  info: (msg) => console.log(msg),
  error: (msg, err) => console.error(msg, err),
};

// ── Feature flags ──────────────────────────────────────────────────────────────

export interface PipelineFlags {
  /** Skip decideStyle — style and editPlan will be null */
  skipStyle?: boolean;
  /** Skip generateEditPlan — editPlan will be null */
  skipEditPlan?: boolean;
  /** Skip generateCaption and refineCaption — caption will be null */
  skipCaption?: boolean;
  /** Skip refineCaption — caption will contain the raw generated text */
  skipRefine?: boolean;
  /** Skip rendering — mediaUrl will be null */
  skipRender?: boolean;
}

// ── Types ──────────────────────────────────────────────────────────────────────

export interface ProcessMediaInput {
  mediaUrl: string;
  mediaType?: "image" | "video";
  mode?: "normal" | "viral";
  /** When set, skips AI style decisions and uses the template's preset directly. */
  templateId?: string;
  /** User style preferences resolved before enqueue — injected into AI prompts. */
  userPreferences?: InlineUserPreferences;
}

export interface PipelineResult {
  /** URL of the rendered output (null if rendering failed or was skipped). */
  mediaUrl: string | null;
  /** Final caption. Text is refined if refineCaption ran, otherwise raw. */
  caption: Caption | null;
  analysis: ContentAnalysis | null;
  style: StyleDecision | null;
}

// ── Step runner ────────────────────────────────────────────────────────────────

async function runStep<T>(
  name: string,
  fn: () => Promise<T>,
  logger: Logger
): Promise<T | null> {
  logger.info(`[pipeline] ▶ ${name}`);
  try {
    const result = await fn();
    logger.info(`[pipeline] ✓ ${name}`);
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logger.error(`[pipeline] ✗ ${name}: ${message}`, error);
    return null;
  }
}

// ── Pipeline ───────────────────────────────────────────────────────────────────

export async function processMedia(
  input: ProcessMediaInput,
  flags: PipelineFlags = {},
  logger: Logger = defaultLogger
): Promise<PipelineResult> {
  const { mediaUrl, mediaType = "image", mode = "normal", templateId, userPreferences } = input;
  const {
    skipStyle = false,
    skipEditPlan = false,
    skipCaption = false,
    skipRefine = false,
    skipRender = false,
  } = flags;

  // ── Step 1: analyzeContent (cache-first) ──────────────────────────────────
  let analysis: ContentAnalysis | null = null;
  const cachedAnalysis = await getCachedAnalysis(mediaUrl);
  if (cachedAnalysis) {
    analysis = cachedAnalysis;
    logger.info("[pipeline] ✓ analyzeContent (cache hit)");
  } else {
    analysis = await runStep(
      "analyzeContent",
      () => analyzeContent({ mediaUrl, mediaType }),
      logger
    );
    if (analysis) await setCachedAnalysis(mediaUrl, analysis);
  }

  // ── Step 2: decideStyle — OR template override ────────────────────────────
  // When a templateId is provided the AI call is skipped entirely.
  // The template's style and preset are used directly, preserving the creator's
  // intent without AI re-interpretation.
  let style: StyleDecision | null = null;
  let preset: StylePreset | null = null;
  let templateHints: { name: string; category: string; tags: string[] } | undefined;

  if (!skipStyle && templateId) {
    // ── Template path ────────────────────────────────────────────────────────
    const resolved = await runStep(
      "resolveTemplate",
      () => resolveTemplateToPreset(templateId),
      logger
    );
    if (resolved) {
      style  = templateToStyleDecision(resolved.template, resolved.preset);
      preset = resolved.preset;
      templateHints = {
        name:     resolved.template.name,
        category: resolved.template.category,
        tags:     resolved.template.tags,
      };
      logger.info(
        `[pipeline] ✓ template override: "${resolved.template.name}" → ${resolved.preset.id}`
      );
    }
  } else if (!skipStyle && analysis) {
    // ── AI path (cache-first) ────────────────────────────────────────────────
    const cachedStyle = await getCachedStyle(analysis);
    if (cachedStyle) {
      style = cachedStyle;
      logger.info("[pipeline] ✓ decideStyle (cache hit)");
    } else {
      style = await runStep(
        "decideStyle",
        () => decideStyle({ analysis: analysis!, mode, userPreferences: userPreferences ?? undefined }),
        logger
      );
      if (style) await setCachedStyle(analysis, style);
    }

    // Step 2b: resolvePreset — merges AI pacing/color_tone on top of base preset
    preset = style ? resolvePreset(style) : null;
    if (preset) {
      logger.info(`[pipeline] ✓ resolvePreset → ${preset.id} (${preset.name})`);
    }
  } else if (skipStyle) {
    logger.info("[pipeline] — decideStyle skipped (flag)");
  } else {
    logger.info("[pipeline] — decideStyle skipped (analyzeContent failed)");
  }

  // ── Step 3: generateEditPlan ───────────────────────────────────────────────
  // Requires: style. Must complete before render.
  const canEditPlan = !skipEditPlan && style !== null;
  let editPlan: EditPlan | null = null;

  if (canEditPlan) {
    editPlan = await runStep(
      "generateEditPlan",
      () => generateEditPlan({ style: style!, mode, templateHints, userPreferences: userPreferences ?? undefined }),
      logger
    );
  } else {
    logger.info(skipEditPlan
      ? "[pipeline] — generateEditPlan skipped (flag)"
      : "[pipeline] — generateEditPlan skipped (decideStyle failed or skipped)");
  }

  // ── Step 4: render ─────────────────────────────────────────────────────────
  // Dispatches to image or video renderer based on mediaType.
  // Requires: editPlan + preset. Failure is non-fatal — pipeline continues.
  let renderedMediaUrl: string | null = null;

  if (!skipRender && editPlan && preset) {
    if (mediaType === "image") {
      const result = await runStep(
        "renderImage",
        () => renderImage({ imageUrl: mediaUrl, editPlan: editPlan!, preset: preset! }),
        logger
      );
      renderedMediaUrl = result?.url ?? null;
    } else {
      const result = await runStep(
        "renderVideo",
        () => renderVideo({ videoUrl: mediaUrl, editPlan: editPlan!, preset: preset! }),
        logger
      );
      renderedMediaUrl = result?.url ?? null;
    }
  } else if (skipRender) {
    logger.info("[pipeline] — render skipped (flag)");
  } else {
    logger.info("[pipeline] — render skipped (editPlan or preset unavailable)");
  }

  // ── Steps 5 + 6: generateCaption & refineCaption ───────────────────────────
  const canCaption = !skipCaption && analysis !== null && style !== null;
  let caption: Caption | null = null;

  if (canCaption) {
    caption = await runStep(
      "generateCaption",
      () =>
        generateCaption({
          content_type:    analysis!.content_type,
          mood:            analysis!.mood,
          style:           style!.style,
          setting:         analysis!.setting,
          mode,
          userPreferences: userPreferences ?? undefined,
        }),
      logger
    );
  } else {
    logger.info(skipCaption
      ? "[pipeline] — generateCaption skipped (flag)"
      : "[pipeline] — generateCaption skipped (analyzeContent or decideStyle failed or skipped)");
  }

  if (!skipRefine && caption) {
    const refined = await runStep(
      "refineCaption",
      () => refineCaption({ caption: caption!.caption, mode, userPreferences: userPreferences ?? undefined }),
      logger
    );
    if (refined) {
      caption = { ...caption, caption: refined.caption };
    }
  } else if (skipRefine) {
    logger.info("[pipeline] — refineCaption skipped (flag)");
  } else if (!caption) {
    logger.info("[pipeline] — refineCaption skipped (generateCaption failed or skipped)");
  }

  const result = { mediaUrl: renderedMediaUrl, caption, analysis, style };

  // Viral mode observability — fire-and-forget
  if (mode === "viral") {
    const succeeded = caption !== null;
    if (succeeded) recordViralModeSuccess().catch(() => {});
    else           recordViralModeFailure().catch(() => {});
  }

  return result;
}
