/**
 * Image Rendering Service
 *
 * Applies an AI-generated EditPlan + StylePreset to an image using sharp.
 *
 * Pipeline:
 *   fetch → crop to aspect ratio → camera motion → color grade
 *   → per-effect processing → vignette → save → return URL
 *
 * Each compositing effect (glow, blur_background, vignette) materialises the
 * pipeline to a Buffer, composites, then continues. Pure adjustments
 * (contrast, saturation, temperature, sharpen) are chained in one pass.
 */

import sharp, { type Sharp } from "sharp";
import { randomUUID } from "crypto";
import { writeFile, mkdir } from "fs/promises";
import { join } from "path";
import type { EditPlan } from "@/services/ai/schemas";
import type { StylePreset } from "@/services/styles/styleLibrary";

// ── Types ──────────────────────────────────────────────────────────────────────

export interface RenderInput {
  imageUrl: string;
  editPlan: EditPlan;
  preset: StylePreset;
}

export interface RenderOutput {
  url: string;
  width: number;
  height: number;
  format: string;
}

interface Dimensions {
  width: number;
  height: number;
}

interface Logger {
  info(msg: string): void;
  warn(msg: string): void;
  error(msg: string, err?: unknown): void;
}

const log: Logger = {
  info:  (msg) => console.log(`[render] ${msg}`),
  warn:  (msg) => console.warn(`[render] ${msg}`),
  error: (msg, err) => console.error(`[render] ${msg}`, err),
};

// ── Storage ────────────────────────────────────────────────────────────────────
// Swap saveOutput() for an S3 implementation without touching the rest.

async function saveOutput(buffer: Buffer, filename: string): Promise<string> {
  const dir = join(process.cwd(), "public", "rendered");
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, filename), buffer);
  return `/rendered/${filename}`;
}

// ── Image fetch ────────────────────────────────────────────────────────────────

async function fetchImage(url: string): Promise<Buffer> {
  const { readFile } = await import("fs/promises");

  if (url.startsWith("file://")) {
    return readFile(url.slice(7));
  }

  if (url.startsWith("/")) {
    return readFile(join(process.cwd(), "public", url));
  }

  // For localhost URLs (dev uploads), read directly from disk to avoid
  // depending on the HTTP server being available in the worker process.
  try {
    const parsed = new URL(url);
    if (parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1") {
      const relativePath = parsed.pathname.replace(/^\//, "");
      return readFile(join(process.cwd(), "public", relativePath));
    }
  } catch {
    // Not a valid URL — fall through to fetch
  }

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Failed to fetch image: ${response.status} ${response.statusText}`);
  }
  return Buffer.from(await response.arrayBuffer());
}

// ── Aspect ratio ───────────────────────────────────────────────────────────────

function parseRatio(ratio: string): { w: number; h: number } {
  const [w, h] = ratio.split(":").map(Number);
  return { w, h };
}

/**
 * Center-crops the image to match the preset's platform aspect ratio.
 * Never upscales — only crops.
 */
async function cropToAspectRatio(
  buf: Buffer,
  aspectRatio: string,
  dims: Dimensions
): Promise<Buffer> {
  const { w: rw, h: rh } = parseRatio(aspectRatio);
  const targetRatio = rw / rh;
  const srcRatio = dims.width / dims.height;

  if (Math.abs(targetRatio - srcRatio) < 0.01) return buf; // already correct

  let cropW: number;
  let cropH: number;

  if (srcRatio > targetRatio) {
    // Source is wider — crop sides
    cropH = dims.height;
    cropW = Math.round(dims.height * targetRatio);
  } else {
    // Source is taller — crop top/bottom
    cropW = dims.width;
    cropH = Math.round(dims.width / targetRatio);
  }

  const left = Math.round((dims.width - cropW) / 2);
  const top  = Math.round((dims.height - cropH) / 2);

  log.info(`crop: ${dims.width}x${dims.height} → ${cropW}x${cropH} (${aspectRatio})`);

  return sharp(buf)
    .extract({ left, top, width: cropW, height: cropH })
    .toBuffer();
}

// ── Camera motion simulation ───────────────────────────────────────────────────

/**
 * Simulates camera motion by cropping and scaling a static image.
 *
 * slow_zoom_in  → tight center crop (feels zoomed in)
 * slow_zoom_out → letterbox padding (feels pulled back)
 * pan           → offset crop from left-center (mid-pan frame)
 * static        → unchanged
 */
async function applyCameraMotion(
  buf: Buffer,
  motion: string,
  dims: Dimensions
): Promise<Buffer> {
  const ZOOM_FACTOR = 0.12; // 12% crop from each edge

  switch (motion) {
    case "slow_zoom_in": {
      const pad = Math.round(Math.min(dims.width, dims.height) * ZOOM_FACTOR);
      const cropW = dims.width  - pad * 2;
      const cropH = dims.height - pad * 2;
      log.info(`camera: slow_zoom_in (crop ${pad}px each edge → resize back)`);
      return sharp(buf)
        .extract({ left: pad, top: pad, width: cropW, height: cropH })
        .resize(dims.width, dims.height)
        .toBuffer();
    }

    case "slow_zoom_out": {
      const padX = Math.round(dims.width  * ZOOM_FACTOR * 0.6);
      const padY = Math.round(dims.height * ZOOM_FACTOR * 0.6);
      log.info(`camera: slow_zoom_out (extend canvas by ${padX}/${padY}px)`);
      return sharp(buf)
        .resize(dims.width - padX * 2, dims.height - padY * 2)
        .extend({ top: padY, bottom: padY, left: padX, right: padX, background: { r: 0, g: 0, b: 0, alpha: 1 } })
        .toBuffer();
    }

    case "pan": {
      // Crop from ~25% left offset — simulates a mid-pan frame
      const padX = Math.round(dims.width * ZOOM_FACTOR);
      const cropW = dims.width - padX;
      log.info(`camera: pan (left-offset crop → resize back)`);
      return sharp(buf)
        .extract({ left: padX, top: 0, width: cropW, height: dims.height })
        .resize(dims.width, dims.height)
        .toBuffer();
    }

    default:
      return buf;
  }
}

// ── Color grading ──────────────────────────────────────────────────────────────

/**
 * Builds a 3×3 recomb matrix to shift colour temperature.
 * Positive temperature → warmer (more red/green, less blue).
 * Negative temperature → cooler (more blue, less red).
 */
function temperatureMatrix(temp: number): number[][] {
  const t = Math.max(-100, Math.min(100, temp)) / 100; // clamp -1 to 1
  const warm = Math.max(0, t);
  const cool = Math.max(0, -t);

  return [
    [1 + warm * 0.12, 0,              -cool * 0.04],
    [0,               1 + warm * 0.04,  0          ],
    [-warm * 0.08,    0,               1 + cool * 0.15],
  ];
}

/**
 * Applies all color adjustments in a single sharp pipeline pass.
 * Order matters: contrast → saturation → temperature → shadow lift.
 */
async function applyColorGrade(
  buf: Buffer,
  color: StylePreset["color"]
): Promise<Buffer> {
  // contrast: map preset value (e.g. +22) to sharp linear(a, b)
  // linear(a, b): output = a * input + b
  // a > 1 = more contrast, b shifts midpoint to keep 128 neutral
  const a = 1 + color.contrast / 100;
  const b = 128 * (1 - a);

  // saturation: preset value (e.g. -15) → multiplier (0.85)
  const satMult = Math.max(0, 1 + color.saturation / 100);

  // shadow lift → gamma (lift > 0 raises shadows, max lift ~20 → gamma ~1.3)
  const shadowLift = typeof color.shadows.lift === "number" ? color.shadows.lift : 0;
  const gamma = 1 + (shadowLift / 100) * 1.5;
  // sharp.gamma() requires [1.0, 3.0]; values below 1.0 are silently skipped
  const clampedGamma = Math.max(1.0, Math.min(3.0, gamma));

  log.info(
    `color_grade: contrast=${color.contrast} sat=${color.saturation} temp=${color.temperature} gamma=${clampedGamma.toFixed(2)}`
  );

  return (
    sharp(buf)
      .linear(a, b)                                 // contrast
      .modulate({ saturation: satMult })             // saturation
      .gamma(clampedGamma)                           // shadow lift
      .recomb(temperatureMatrix(color.temperature))  // temperature
      .toBuffer()
  );
}

// ── Effects ────────────────────────────────────────────────────────────────────

function applySharpen(pipeline: Sharp): Sharp {
  log.info("effect: sharpen");
  // sigma 1.2, flat 0.5, jagged 0.5 — subtle, not crunchy
  return pipeline.sharpen({ sigma: 1.2, m1: 0.5, m2: 0.5 });
}

/**
 * Glow — soft dreamy highlight bloom.
 * Composites a heavily blurred, brightened copy over the original
 * using 'screen' blend (brightens highlights without blowing out midtones).
 */
async function applyGlow(buf: Buffer, dims: Dimensions): Promise<Buffer> {
  log.info("effect: glow");

  const glowLayer = await sharp(buf)
    .blur(18)
    .modulate({ brightness: 1.15 })
    .toBuffer();

  return sharp(buf)
    .composite([{
      input: glowLayer,
      blend: "screen",
      left: 0,
      top: 0,
    }])
    .toBuffer();
}

/**
 * Blur background — radial focus simulation.
 * Blurs the full image, then composites a masked version of the original
 * over it so the center stays sharp and edges blur out.
 * Not true subject-aware background blur — uses a radial gradient mask.
 */
async function applyBlurBackground(buf: Buffer, dims: Dimensions): Promise<Buffer> {
  log.info("effect: blur_background");

  // Step 1: heavily blur the full image
  const blurredBg = await sharp(buf).blur(14).toBuffer();

  // Step 2: create a radial gradient mask (white center → black edges)
  const maskSvg = Buffer.from(`
    <svg width="${dims.width}" height="${dims.height}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <radialGradient id="m" cx="50%" cy="50%" r="50%">
          <stop offset="25%"  stop-color="white" stop-opacity="1"/>
          <stop offset="100%" stop-color="black" stop-opacity="1"/>
        </radialGradient>
      </defs>
      <rect width="100%" height="100%" fill="url(#m)"/>
    </svg>
  `);

  // Step 3: apply the mask to the sharp original (dest-in = keep original where mask is white)
  const maskedOriginal = await sharp(buf)
    .ensureAlpha()
    .composite([{ input: maskSvg, blend: "dest-in" }])
    .toBuffer();

  // Step 4: composite masked sharp original over blurred background
  return sharp(blurredBg)
    .composite([{ input: maskedOriginal, blend: "over" }])
    .flatten({ background: { r: 0, g: 0, b: 0 } })
    .toBuffer();
}

/**
 * Vignette — darkens the edges of the frame.
 * Composites an SVG radial gradient (transparent center → dark edges)
 * over the image using 'multiply' blend.
 */
async function applyVignette(buf: Buffer, dims: Dimensions, intensity: number): Promise<Buffer> {
  if (intensity <= 0) return buf;
  log.info(`effect: vignette (intensity=${intensity})`);

  const vignetteSvg = Buffer.from(`
    <svg width="${dims.width}" height="${dims.height}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <radialGradient id="v" cx="50%" cy="50%" r="70%">
          <stop offset="0%"   stop-color="black" stop-opacity="0"/>
          <stop offset="100%" stop-color="black" stop-opacity="${intensity.toFixed(2)}"/>
        </radialGradient>
      </defs>
      <rect width="100%" height="100%" fill="url(#v)"/>
    </svg>
  `);

  return sharp(buf)
    .composite([{ input: vignetteSvg, blend: "multiply" }])
    .toBuffer();
}

// ── Letterbox overlay ──────────────────────────────────────────────────────────

/**
 * Adds black letterbox bars (top + bottom) for cinematic 2.39:1 ratio.
 * Only applied when preset.platform.letterbox is true.
 */
async function applyLetterbox(buf: Buffer, dims: Dimensions): Promise<Buffer> {
  log.info("effect: letterbox");

  // Standard cinema scope — bars at top/bottom covering ~11% of height each
  const barH = Math.round(dims.height * 0.115);
  const barSvg = Buffer.from(`
    <svg width="${dims.width}" height="${dims.height}" xmlns="http://www.w3.org/2000/svg">
      <rect x="0" y="0"                        width="${dims.width}" height="${barH}"   fill="black"/>
      <rect x="0" y="${dims.height - barH}"    width="${dims.width}" height="${barH}"   fill="black"/>
    </svg>
  `);

  return sharp(buf)
    .composite([{ input: barSvg, blend: "over" }])
    .toBuffer();
}

// ── Main render pipeline ───────────────────────────────────────────────────────

export async function renderImage(
  input: RenderInput
): Promise<RenderOutput> {
  const { imageUrl, editPlan, preset } = input;
  const effects = new Set(editPlan.effects);

  log.info(`starting render: preset=${preset.id} effects=[${editPlan.effects.join(",")}] motion=${editPlan.camera_motion}`);

  // 1. Fetch
  log.info(`fetch: ${imageUrl}`);
  let buf = await fetchImage(imageUrl);

  // 2. Get dimensions
  let meta = await sharp(buf).metadata();
  if (!meta.width || !meta.height) throw new Error("Could not read image dimensions");
  let dims: Dimensions = { width: meta.width, height: meta.height };

  // 3. Crop to platform aspect ratio
  buf = await cropToAspectRatio(buf, preset.platform.aspect_ratio, dims);
  meta = await sharp(buf).metadata();
  dims = { width: meta.width!, height: meta.height! };

  // 4. Camera motion simulation
  const motion = editPlan.camera_motion ?? preset.camera.motion;
  buf = await applyCameraMotion(buf, motion, dims);

  // 5. Color grade (single-pass: contrast + saturation + temperature + shadow lift)
  buf = await applyColorGrade(buf, preset.color);

  // 6. Sharpen (chained into next pass)
  if (effects.has("color_grade") || effects.has("sharpen")) {
    let pipeline = sharp(buf);
    if (effects.has("sharpen")) {
      pipeline = applySharpen(pipeline);
    }
    buf = await pipeline.toBuffer();
  }

  // 7. Glow (compositing — requires its own pass)
  if (effects.has("glow")) {
    try {
      buf = await applyGlow(buf, dims);
    } catch (err) {
      log.warn("glow effect failed, skipping");
      log.error("glow error", err);
    }
  }

  // 8. Blur background (compositing — requires its own pass)
  if (effects.has("blur_background")) {
    try {
      buf = await applyBlurBackground(buf, dims);
    } catch (err) {
      log.warn("blur_background effect failed, skipping");
      log.error("blur_background error", err);
    }
  }

  // 9. Vignette
  if (preset.color.vignette > 0) {
    buf = await applyVignette(buf, dims, preset.color.vignette);
  }

  // 10. Letterbox
  if (preset.platform.letterbox) {
    buf = await applyLetterbox(buf, dims);
  }

  // 11. Final encode — JPEG at 92% quality
  const finalBuf = await sharp(buf)
    .jpeg({ quality: 92, mozjpeg: true })
    .toBuffer();

  const finalMeta = await sharp(finalBuf).metadata();

  // 12. Save
  const filename = `${randomUUID()}.jpg`;
  const url = await saveOutput(finalBuf, filename);

  log.info(`done → ${url} (${finalMeta.width}x${finalMeta.height})`);

  return {
    url,
    width:  finalMeta.width  ?? dims.width,
    height: finalMeta.height ?? dims.height,
    format: "jpeg",
  };
}
