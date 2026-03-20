import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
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
    // Fall back to extracting the first {...} block if there is surrounding text
    const match = stripped.match(/\{[\s\S]*\}/);
    if (match) {
      return JSON.parse(match[0]);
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
  const userContent: Anthropic.MessageParam["content"] =
    mediaType === "image"
      ? [
          {
            type: "image",
            source: { type: "url", url: mediaUrl },
          },
          { type: "text", text: USER_PROMPT },
        ]
      : `${USER_PROMPT}\n\nMedia URL: ${mediaUrl}`;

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
      throw new Error(`Invalid media URL: ${error.message}`);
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
