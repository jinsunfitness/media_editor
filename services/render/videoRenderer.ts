/**
 * Video Rendering Service
 *
 * Converts an EditPlan + StylePreset into a processed video using FFmpeg.
 *
 * Single-pass pipeline via -filter_complex:
 *
 *   trim clips
 *   → per-clip effects  (slow_motion via setpts)
 *   → transitions       (xfade chains for fade/zoom, concat for cut)
 *   → scale             (crop/pad to platform resolution)
 *   → camera motion     (zoompan)
 *   → color grade       (eq + colorbalance)
 *   → sharpen           (unsharp)
 *   → glow              (split → gblur → blend:screen)
 *   → text overlays     (drawtext per overlay)
 *   → vignette
 *   → H.264/AAC encode
 *
 * FFmpeg must be available on PATH, or installed via the ffmpeg-static package.
 */

import { spawn }   from "child_process";
import { mkdir }   from "fs/promises";
import { join }    from "path";
import { randomUUID } from "crypto";
import type { EditPlan }    from "@/services/ai/schemas";
import type { StylePreset, PresetColor, PresetTypography } from "@/services/styles/styleLibrary";

// ── Types ──────────────────────────────────────────────────────────────────────

export interface RenderVideoInput {
  videoUrl:  string;
  editPlan:  EditPlan;
  preset:    StylePreset;
}

export interface RenderVideoOutput {
  url:      string;
  duration: number;   // seconds
  width:    number;
  height:   number;
  format:   string;
}

interface ClipSegment {
  start: number;
  end:   number;
  type:  string;
}

interface TextOverlay {
  text:  string;
  start: number;
  end:   number;
}

interface Dimensions { width: number; height: number }

interface Logger {
  info(msg: string): void;
  warn(msg: string): void;
  error(msg: string, err?: unknown): void;
}

// ── Logger ─────────────────────────────────────────────────────────────────────

const log: Logger = {
  info:  (msg)      => console.log(`[videoRender] ${msg}`),
  warn:  (msg)      => console.warn(`[videoRender] ${msg}`),
  error: (msg, err) => console.error(`[videoRender] ${msg}`, err),
};

// ── Constants ──────────────────────────────────────────────────────────────────

const TRANSITION_DURATION_S = 0.4;  // seconds for fade/zoom transitions
const SLOW_MOTION_FACTOR    = 2.0;  // 0.5× speed = 2× PTS multiplier

const FONT_SIZE_MAP: Record<string, number> = {
  small:   36,
  medium:  52,
  large:   68,
  xlarge:  84,
  xxlarge: 108,
};

// ── Utilities ──────────────────────────────────────────────────────────────────

function parseResolution(res: string): Dimensions {
  const [w, h] = res.split("x").map(Number);
  return { width: w, height: h };
}

/**
 * Returns the effective OUTPUT duration of a clip, accounting for slow motion.
 * Slow motion is applied only to "highlight" type clips.
 */
function effectiveDuration(clip: ClipSegment, applySlowMotion: boolean): number {
  const src = clip.end - clip.start;
  return applySlowMotion && clip.type === "highlight"
    ? src * SLOW_MOTION_FACTOR
    : src;
}

/** Escapes text for use inside FFmpeg's drawtext filter value. */
function escapeDrawtext(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/:/g,  "\\:")
    .replace(/'/g,  "\\'")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]");
}

function applyTextCase(text: string, textCase: string): string {
  if (textCase === "uppercase") return text.toUpperCase();
  if (textCase === "lowercase") return text.toLowerCase();
  return text;
}

function fontPositionXY(position: string): { x: string; y: string } {
  switch (position) {
    case "center":        return { x: "(w-text_w)/2",   y: "(h-text_h)/2"   };
    case "top_third":     return { x: "(w-text_w)/2",   y: "h*0.18"         };
    case "bottom_third":  return { x: "(w-text_w)/2",   y: "h*0.78"         };
    case "bottom_center": return { x: "(w-text_w)/2",   y: "h*0.90"         };
    case "top_left":      return { x: "48",              y: "48"             };
    default:              return { x: "(w-text_w)/2",   y: "h*0.82"         };
  }
}

/** Resolves font for FFmpeg drawtext. Uses system font name via fontconfig. */
function resolveFont(fontStack: string[]): string {
  // Map common web font names to system/fontconfig equivalents.
  // FFmpeg resolves these via fontconfig; falls back to system default if missing.
  const FONT_ALIASES: Record<string, string> = {
    "'Bebas Neue'":          "BebasNeue",
    "'Inter'":               "Inter",
    "'Cormorant Garamond'":  "Cormorant Garamond",
    "'Playfair Display'":    "Playfair Display",
    "'DM Sans'":             "DM Sans",
    "Georgia":               "Georgia",
    "Impact":                "Impact",
    "Arial Black":           "Arial Black",
    "Arial":                 "Arial",
    "serif":                 "Georgia",
    "sans-serif":            "Arial",
  };
  for (const font of fontStack) {
    const alias = FONT_ALIASES[font.trim()];
    if (alias) return alias;
  }
  return "Arial";
}

// ── Filter builders ────────────────────────────────────────────────────────────
// Each builder returns a raw filter_complex fragment string (no semicolons).
// The assembler joins them and adds semicolons.

/**
 * Builds trim + optional slow-motion filter for each clip.
 * Returns { parts[], labels[] } where labels are the output pad names.
 */
function buildClipTrimFilters(
  clips: ClipSegment[],
  applySlowMotion: boolean
): { parts: string[]; labels: string[] } {
  const parts:  string[] = [];
  const labels: string[] = [];

  for (let i = 0; i < clips.length; i++) {
    const c     = clips[i];
    const label = `c${i}v`;
    const isSlow = applySlowMotion && c.type === "highlight";

    const ptsExpr = isSlow
      ? `${SLOW_MOTION_FACTOR}*(PTS-STARTPTS)`
      : "PTS-STARTPTS";

    parts.push(
      `[0:v]trim=start=${c.start}:end=${c.end},setpts=${ptsExpr}[${label}]`
    );
    labels.push(label);
  }

  return { parts, labels };
}

/**
 * Builds audio trim for each clip (without slow-motion — audio stays at source speed).
 * Mutes audio for slow-motion clips to avoid pitch distortion.
 */
function buildAudioTrimFilters(
  clips: ClipSegment[],
  applySlowMotion: boolean
): { parts: string[]; labels: string[]; durations: number[] } {
  const parts:     string[] = [];
  const labels:    string[] = [];
  const durations: number[] = [];

  for (let i = 0; i < clips.length; i++) {
    const c      = clips[i];
    const label  = `a${i}`;
    const isSlow = applySlowMotion && c.type === "highlight";
    const dur    = effectiveDuration(c, applySlowMotion);

    if (isSlow) {
      // Generate silence for slow-motion clips
      parts.push(`aevalsrc=0:d=${dur.toFixed(3)}[${label}]`);
    } else {
      parts.push(
        `[0:a]atrim=start=${c.start}:end=${c.end},asetpts=PTS-STARTPTS[${label}]`
      );
    }

    labels.push(label);
    durations.push(dur);
  }

  return { parts, labels, durations };
}

/**
 * Chains clips into a single stream using either:
 *   - xfade (for "fade" and "zoom" transitions)
 *   - concat (for "cut" transitions)
 *
 * Returns the filter parts and the final output label.
 */
function buildVideoTransitionChain(
  clipLabels:   string[],
  clipDurations: number[],
  transitions:  string[]
): { parts: string[]; finalLabel: string } {
  const primaryTransition = transitions.find(t => t !== "cut") ?? "cut";

  // ── All cuts: use concat ───────────────────────────────────────────────────
  if (primaryTransition === "cut") {
    const inputs = clipLabels.map(l => `[${l}]`).join("");
    return {
      parts:      [`${inputs}concat=n=${clipLabels.length}:v=1:a=0[transitioned]`],
      finalLabel: "transitioned",
    };
  }

  // ── Fade or zoom: chain xfade ──────────────────────────────────────────────
  const xfadeTransition = primaryTransition === "zoom" ? "zoomin" : "fade";
  const td = TRANSITION_DURATION_S;
  const parts: string[] = [];
  let prevLabel = clipLabels[0];
  let cumulativeOffset = 0;

  for (let i = 1; i < clipLabels.length; i++) {
    const outLabel = i === clipLabels.length - 1 ? "transitioned" : `xf${i}`;
    // Accumulate: each clip contributes its duration minus one transition duration
    // because the xfade overlaps that many seconds with the next clip.
    cumulativeOffset += clipDurations[i - 1] - td;
    const offset = Math.max(0, cumulativeOffset).toFixed(3);

    parts.push(
      `[${prevLabel}][${clipLabels[i]}]xfade=transition=${xfadeTransition}:duration=${td}:offset=${offset}[${outLabel}]`
    );
    prevLabel = outLabel;
  }

  return { parts, finalLabel: "transitioned" };
}

/**
 * Chains audio clips using concat (with optional acrossfade for non-cut transitions).
 */
function buildAudioTransitionChain(
  audioLabels:    string[],
  audioDurations: number[],
  transitions:    string[],
  totalDuration:  number
): { parts: string[]; finalLabel: string } {
  const primaryTransition = transitions.find(t => t !== "cut") ?? "cut";
  const parts: string[] = [];

  if (primaryTransition === "cut" || audioLabels.length === 1) {
    const inputs = audioLabels.map(l => `[${l}]`).join("");
    parts.push(`${inputs}concat=n=${audioLabels.length}:v=0:a=1[raw_audio]`);
  } else {
    // Chain acrossfade
    let prev = audioLabels[0];
    for (let i = 1; i < audioLabels.length; i++) {
      const out = i === audioLabels.length - 1 ? "raw_audio" : `af${i}`;
      parts.push(`[${prev}][${audioLabels[i]}]acrossfade=d=${TRANSITION_DURATION_S}[${out}]`);
      prev = out;
    }
  }

  // Fade in/out on the final audio
  const fadeOutStart = Math.max(0, totalDuration - 0.6).toFixed(3);
  parts.push(
    `[raw_audio]afade=t=in:st=0:d=0.4,afade=t=out:st=${fadeOutStart}:d=0.6[outa]`
  );

  return { parts, finalLabel: "outa" };
}

/** Scale and pad video to the exact platform resolution. */
function buildScaleFilter(input: string, resolution: string, output: string): string {
  const { width: w, height: h } = parseResolution(resolution);
  // scale down to fit (preserving aspect), then pad to exact size
  return `[${input}]scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=black[${output}]`;
}

/**
 * Zoompan for camera motion simulation.
 * d=100000 keeps the animation running for the full clip duration.
 */
function buildCameraMotionFilter(
  input:    string,
  motion:   string,
  resolution: string,
  output:   string
): string | null {
  const { width: w, height: h } = parseResolution(resolution);
  const s = `${w}x${h}`;
  const d = 100000; // frames — effectively infinite, stops at clip end

  switch (motion) {
    case "slow_zoom_in":
      return `[${input}]zoompan=z='min(zoom+0.0015,1.5)':d=${d}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${s}[${output}]`;

    case "slow_zoom_out":
      return `[${input}]zoompan=z='if(lte(zoom,1.0),1.5,max(1.001,zoom-0.0015))':d=${d}:x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':s=${s}[${output}]`;

    case "pan":
      return `[${input}]zoompan=z=1.2:d=${d}:x='min(x+0.5,iw-iw/zoom)':y='ih/2-(ih/zoom/2)':s=${s}[${output}]`;

    default: // static — no zoompan
      return null;
  }
}

/**
 * Color grade via eq (contrast/brightness/saturation/gamma) +
 * colorbalance (temperature/tone).
 */
function buildColorGradeFilter(input: string, color: PresetColor, output: string): string {
  // eq parameters
  const contrast   = Math.max(0.5, Math.min(3.0, 1 + color.contrast   / 100));
  const saturation = Math.max(0.0, Math.min(3.0, 1 + color.saturation / 100));
  const shadowLift = typeof color.shadows.lift === "number" ? color.shadows.lift : 0;
  const gamma      = Math.max(0.5, Math.min(3.0, 1 + (shadowLift / 100) * 1.2));

  // colorbalance for temperature: positive = warm (boost R, cut B), negative = cool
  const temp  = Math.max(-100, Math.min(100, color.temperature)) / 100;
  const rs    =  temp * 0.10;   // red shadows shift
  const gs    =  temp * 0.04;   // green shadows shift
  const bs    = -temp * 0.08;   // blue shadows shift
  const rh    =  temp * 0.06;   // red highlights shift
  const bh    = -temp * 0.06;   // blue highlights shift

  const eq = `eq=contrast=${contrast.toFixed(3)}:saturation=${saturation.toFixed(3)}:gamma=${gamma.toFixed(3)}`;
  const cb = `colorbalance=rs=${rs.toFixed(3)}:gs=${gs.toFixed(3)}:bs=${bs.toFixed(3)}:rh=${rh.toFixed(3)}:bh=${bh.toFixed(3)}`;

  return `[${input}]${eq},${cb}[${output}]`;
}

/** Subtle sharpening via unsharp. */
function buildSharpenFilter(input: string, output: string): string {
  // luma_msize 3×3, luma_amount 0.8 — noticeable but not harsh
  return `[${input}]unsharp=luma_msize_x=3:luma_msize_y=3:luma_amount=0.8:chroma_msize_x=3:chroma_msize_y=3:chroma_amount=0.4[${output}]`;
}

/**
 * Glow effect — screen-blends a blurred, brightened copy over the source.
 * Produces soft highlight bloom without washing out midtones.
 */
function buildGlowFilter(input: string, output: string): string[] {
  return [
    `[${input}]split[glow_base][glow_src]`,
    `[glow_src]gblur=sigma=18,curves=all='0/0 0.5/0.55 1/1.1'[glow_layer]`,
    `[glow_base][glow_layer]blend=all_mode=screen:all_opacity=0.28[${output}]`,
  ];
}

/** Vignette — darkens frame edges. angle controls radius (PI/4 to PI/3). */
function buildVignetteFilter(input: string, intensity: number, output: string): string {
  // Map 0–1 intensity to PI/6–PI/2 angle range
  const angle = (Math.PI / 6 + (intensity * Math.PI) / 4).toFixed(4);
  return `[${input}]vignette=angle=${angle}:mode=forward[${output}]`;
}

/**
 * Builds drawtext filters for all text overlays.
 * Chains them sequentially: each overlay gets a new labeled output.
 */
function buildDrawtextFilters(
  overlays:    TextOverlay[],
  typography:  PresetTypography,
  startLabel:  string
): { parts: string[]; finalLabel: string } {
  if (!overlays.length) return { parts: [], finalLabel: startLabel };

  const font     = resolveFont(typography.font_stack);
  const fontSize = FONT_SIZE_MAP[typography.size_scale] ?? 52;
  const color    = typography.color.replace("#", "");
  const { x, y } = fontPositionXY(typography.position);
  // Add legibility border for all text
  const border   = `borderw=3:bordercolor=0x000000@0.7`;

  const parts:  string[] = [];
  let   inLabel = startLabel;

  for (let i = 0; i < overlays.length; i++) {
    const overlay  = overlays[i];
    const outLabel = i === overlays.length - 1 ? "with_text" : `dt${i}`;
    const text     = escapeDrawtext(
      applyTextCase(overlay.text, typography.case)
    );
    const enable   = `between(t\\,${overlay.start}\\,${overlay.end})`;

    parts.push(
      `[${inLabel}]drawtext=font='${font}':fontsize=${fontSize}:fontcolor=0x${color}:${border}:x=${x}:y=${y}:text='${text}':enable='${enable}'[${outLabel}]`
    );
    inLabel = outLabel;
  }

  return { parts, finalLabel: "with_text" };
}

// ── Filter complex assembler ───────────────────────────────────────────────────

interface FilterComplexResult {
  filterComplex: string;
  videoMapLabel: string;
  audioMapLabel: string;
  totalDuration: number;
}

function assembleFilterComplex(
  editPlan: EditPlan,
  preset:   StylePreset
): FilterComplexResult {
  const clips       = editPlan.clip_structure as ClipSegment[];
  const effects     = new Set(editPlan.effects);
  const transitions = editPlan.transitions;
  const overlays    = (editPlan.text_overlays ?? []) as TextOverlay[];
  const resolution  = preset.platform.resolution;
  const motion      = editPlan.camera_motion ?? preset.camera.motion;

  const applySlowMotion = effects.has("slow_motion");

  const allParts: string[] = [];

  // ── 1. Clip trims ────────────────────────────────────────────────────────────
  const { parts: trimParts, labels: clipLabels } =
    buildClipTrimFilters(clips, applySlowMotion);
  allParts.push(...trimParts);

  const clipDurations = clips.map(c => effectiveDuration(c, applySlowMotion));

  // ── 2. Audio trims ──────────────────────────────────────────────────────────
  const { parts: audioTrimParts, labels: audioLabels, durations: audioDurations } =
    buildAudioTrimFilters(clips, applySlowMotion);
  allParts.push(...audioTrimParts);

  // ── 3. Video transitions ─────────────────────────────────────────────────────
  const { parts: transitionParts, finalLabel: afterTransitions } =
    buildVideoTransitionChain(clipLabels, clipDurations, transitions);
  allParts.push(...transitionParts);

  // Total output duration (accounting for xfade overlaps)
  const hasXfade = transitions.some(t => t !== "cut");
  const numBoundaries = clips.length - 1;
  const totalDuration = hasXfade
    ? clipDurations.reduce((a, b) => a + b, 0) - numBoundaries * TRANSITION_DURATION_S
    : clipDurations.reduce((a, b) => a + b, 0);

  // ── 4. Audio transitions ──────────────────────────────────────────────────
  const { parts: audioTransitionParts, finalLabel: audioFinalLabel } =
    buildAudioTransitionChain(audioLabels, audioDurations, transitions, totalDuration);
  allParts.push(...audioTransitionParts);

  // ── 5. Scale to platform resolution ─────────────────────────────────────────
  allParts.push(buildScaleFilter(afterTransitions, resolution, "scaled"));
  let currentLabel = "scaled";

  // ── 6. Camera motion (zoompan) ───────────────────────────────────────────────
  const cameraFilter = buildCameraMotionFilter(currentLabel, motion, resolution, "motioned");
  if (cameraFilter) {
    allParts.push(cameraFilter);
    currentLabel = "motioned";
    log.info(`camera motion: ${motion} (zoompan — slower to encode, higher quality)`);
  }

  // ── 7. Color grade ───────────────────────────────────────────────────────────
  allParts.push(buildColorGradeFilter(currentLabel, preset.color, "colored"));
  currentLabel = "colored";

  // ── 8. Sharpen ───────────────────────────────────────────────────────────────
  if (effects.has("sharpen")) {
    allParts.push(buildSharpenFilter(currentLabel, "sharpened"));
    currentLabel = "sharpened";
  }

  // ── 9. Glow ──────────────────────────────────────────────────────────────────
  if (effects.has("glow")) {
    const glowParts = buildGlowFilter(currentLabel, "glowed");
    allParts.push(...glowParts);
    currentLabel = "glowed";
  }

  // ── 10. Text overlays ────────────────────────────────────────────────────────
  const { parts: textParts, finalLabel: afterText } =
    buildDrawtextFilters(overlays, preset.typography, currentLabel);
  if (textParts.length) {
    allParts.push(...textParts);
    currentLabel = afterText;
  }

  // ── 11. Vignette ─────────────────────────────────────────────────────────────
  if (preset.color.vignette > 0) {
    allParts.push(buildVignetteFilter(currentLabel, preset.color.vignette, "vignetted"));
    currentLabel = "vignetted";
  }

  const filterComplex = allParts.join(";\n");

  return {
    filterComplex,
    videoMapLabel: currentLabel,
    audioMapLabel: audioFinalLabel,
    totalDuration,
  };
}

// ── FFmpeg execution ──────────────────────────────────────────────────────────

function getFFmpegBin(): string {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("ffmpeg-static") as string;
  } catch {
    return "ffmpeg"; // fall back to system PATH
  }
}

function runFFmpeg(args: string[]): Promise<void> {
  const bin = getFFmpegBin();
  const cmd = `${bin} ${args.map(a => (a.includes(" ") ? `"${a}"` : a)).join(" ")}`;
  log.info(`command:\n${cmd}\n`);

  return new Promise((resolve, reject) => {
    const proc = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });

    const stderr: string[] = [];
    proc.stderr.on("data", (chunk: Buffer) => {
      stderr.push(chunk.toString());
    });

    proc.on("close", (code) => {
      if (code === 0) {
        resolve();
      } else {
        const detail = stderr.slice(-20).join("").trim();
        reject(new Error(`FFmpeg exited with code ${code}:\n${detail}`));
      }
    });

    proc.on("error", (err) => {
      reject(new Error(`Failed to spawn FFmpeg: ${err.message}`));
    });
  });
}

// ── Storage ───────────────────────────────────────────────────────────────────

async function saveOutput(_buffer: null, filename: string): Promise<string> {
  // Videos are written directly to disk by FFmpeg.
  // This function exists as a hook for S3 upload later.
  //
  // For S3: read the temp file, upload to S3, delete temp, return S3 URL.
  return `/rendered/${filename}`;
}

// ── Main export ───────────────────────────────────────────────────────────────

export async function renderVideo(input: RenderVideoInput): Promise<RenderVideoOutput> {
  const { videoUrl, editPlan, preset } = input;

  log.info(
    `starting render: preset=${preset.id} clips=${editPlan.clip_structure.length} effects=[${editPlan.effects.join(",")}]`
  );

  const outputDir  = join(process.cwd(), "public", "rendered");
  await mkdir(outputDir, { recursive: true });

  const filename   = `${randomUUID()}.mp4`;
  const outputPath = join(outputDir, filename);

  // Resolve source URL to a path FFmpeg can read (local or HTTP)
  const inputSource = videoUrl.startsWith("/")
    ? join(process.cwd(), "public", videoUrl)
    : videoUrl;

  // Build filter complex
  const { filterComplex, videoMapLabel, audioMapLabel, totalDuration } =
    assembleFilterComplex(editPlan, preset);

  // FFmpeg args
  const { width, height } = parseResolution(preset.platform.resolution);
  const fps = preset.platform.fps;

  const args: string[] = [
    "-y",                          // overwrite output
    "-i",    inputSource,          // input file / URL

    "-filter_complex", filterComplex,

    "-map",  `[${videoMapLabel}]`, // map video output
    "-map",  `[${audioMapLabel}]`, // map audio output

    // Video codec
    "-c:v",  "libx264",
    "-preset", "fast",
    "-crf",  "22",
    "-r",    String(fps),
    "-pix_fmt", "yuv420p",         // broad compatibility

    // Audio codec
    "-c:a",  "aac",
    "-b:a",  "192k",

    // Metadata
    "-movflags", "+faststart",     // web-optimised MP4

    outputPath,
  ];

  await runFFmpeg(args);

  const url = await saveOutput(null, filename);

  log.info(`done → ${url} (${width}x${height}, ~${totalDuration.toFixed(1)}s)`);

  return {
    url,
    duration: totalDuration,
    width,
    height,
    format: "mp4",
  };
}
