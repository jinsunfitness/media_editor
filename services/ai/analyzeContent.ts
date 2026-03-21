import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { readFile } from "fs/promises";
import { join } from "path";
import { anthropic, DEFAULT_MODEL } from "./client";
import { prompts } from "./prompts";
import {
  AnalyzeContentInputSchema,
  AnalyzeContentOutputSchema,
  type AnalyzeContentInput,
  type ContentAnalysis,
} from "./schemas";

export type { AnalyzeContentInput, ContentAnalysis };

const { system: SYSTEM_PROMPT, user: USER_PROMPT } = prompts.analyzeContent.v1;

/**
 * Resolves a media URL into an Anthropic image source.
 * Any non-HTTPS URL (localhost, 127.0.0.1, LAN IPs like 192.168.x.x) is read
 * from disk and sent as base64 — Claude only accepts HTTPS URLs.
 * Public HTTPS URLs are passed through directly.
 */
async function resolveImageSource(
  mediaUrl: string
): Promise<Anthropic.Base64ImageSource | Anthropic.URLImageSource> {
  let pathname: string | null = null;
  try {
    const parsed = new URL(mediaUrl);
    if (parsed.protocol !== "https:") {
      pathname = parsed.pathname;
    }
  } catch {
    // not a URL — treat as local path
    pathname = mediaUrl;
  }

  if (pathname) {
    // Strip leading slash and prepend public dir
    const relativePath = pathname.replace(/^\//, "");
    const filePath = join(process.cwd(), "public", relativePath);
    const data = await readFile(filePath);
    const base64 = data.toString("base64");
    const ext = pathname.split(".").pop()?.toLowerCase() ?? "jpeg";
    const mediaTypeMap: Record<string, Anthropic.Base64ImageSource["media_type"]> = {
      jpg: "image/jpeg",
      jpeg: "image/jpeg",
      png: "image/png",
      gif: "image/gif",
      webp: "image/webp",
    };
    return {
      type: "base64",
      media_type: mediaTypeMap[ext] ?? "image/jpeg",
      data: base64,
    };
  }

  return { type: "url", url: mediaUrl };
}

// ── Helpers ────────────────────────────────────────────────────────────────────

/**
 * Safely extracts and parses a JSON object from a string.
 * Handles markdown code fences (```json ... ```) and leading/trailing text.
 */
function safeParseJSON(text: string): unknown {
  const stripped = text
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();

  try {
    return JSON.parse(stripped);
  } catch {
    // Claude sometimes appends prose after the JSON object. Find the first
    // complete '{...}' by counting braces, respecting string literals so that
    // braces inside values don't confuse the depth counter.
    const start = stripped.indexOf("{");
    if (start === -1) throw new Error("Response did not contain valid JSON");

    let depth = 0;
    let inString = false;
    let escaped = false;

    for (let i = start; i < stripped.length; i++) {
      const ch = stripped[i];
      if (escaped) { escaped = false; continue; }
      if (ch === "\\") { escaped = true; continue; }
      if (ch === '"') { inString = !inString; continue; }
      if (inString) continue;
      if (ch === "{") depth++;
      else if (ch === "}") {
        depth--;
        if (depth === 0) {
          return JSON.parse(stripped.slice(start, i + 1));
        }
      }
    }

    throw new Error("Response did not contain valid JSON");
  }
}

// ── Main function ──────────────────────────────────────────────────────────────

export async function analyzeContent(
  input: AnalyzeContentInput
): Promise<ContentAnalysis> {
  const { mediaUrl, mediaType } = AnalyzeContentInputSchema.parse(input);

  // Build user content: images are sent as vision blocks; videos as text context
  let userContent: Anthropic.MessageParam["content"];
  if (mediaType === "image") {
    const imageSource = await resolveImageSource(mediaUrl);
    userContent = [
      { type: "image", source: imageSource },
      { type: "text", text: USER_PROMPT },
    ];
  } else {
    userContent = `${USER_PROMPT}\n\nMedia URL: ${mediaUrl}`;
  }

  try {
    const response = await anthropic.messages.create({
      model: DEFAULT_MODEL,
      max_tokens: 512,
      system: SYSTEM_PROMPT,
      messages: [{ role: "user", content: userContent }],
    });

    const textBlock = response.content.find((b) => b.type === "text");
    if (!textBlock || textBlock.type !== "text") {
      throw new Error("No text content in API response");
    }

    const raw = safeParseJSON(textBlock.text);
    return AnalyzeContentOutputSchema.parse(raw);
  } catch (error) {
    if (error instanceof z.ZodError) {
      throw new Error(
        `Response did not match expected schema: ${error.errors.map((e) => `${e.path.join(".")}: ${e.message}`).join(", ")}`
      );
    }
    if (error instanceof Anthropic.BadRequestError) {
      throw new Error(`Invalid media input: ${error.message}`);
    }
    if (error instanceof Anthropic.RateLimitError) {
      throw new Error("Rate limit exceeded. Please try again later.");
    }
    if (error instanceof Anthropic.APIError) {
      throw new Error(`API error (${error.status}): ${error.message}`);
    }
    throw error;
  }
}
