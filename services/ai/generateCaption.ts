import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { anthropic, DEFAULT_MODEL } from "./client";
import { prompts, viralModeAddendums, buildUserPreferenceAddendum } from "./prompts";
import {
  GenerateCaptionInputSchema,
  GenerateCaptionOutputSchema,
  type GenerateCaptionInput,
  type Caption,
} from "./schemas";

const { system: SYSTEM_PROMPT, user: USER_PROMPT_TEMPLATE } = prompts.generateCaption.v1;

export type { GenerateCaptionInput, Caption };

// ── Helpers ────────────────────────────────────────────────────────────────────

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

export async function generateCaption(
  input: GenerateCaptionInput
): Promise<Caption> {
  const { content_type, mood, style, setting, mode, userPreferences } =
    GenerateCaptionInputSchema.parse(input);

  const systemPrompt =
    SYSTEM_PROMPT +
    (mode === "viral" ? viralModeAddendums.generateCaption : "") +
    buildUserPreferenceAddendum(userPreferences);

  const userPrompt = USER_PROMPT_TEMPLATE
    .replace("{{content_type}}", content_type)
    .replace("{{mood}}", mood)
    .replace("{{style}}", style)
    .replace("{{setting}}", setting);

  try {
    const response = await anthropic.messages.create({
      model: DEFAULT_MODEL,
      max_tokens: 512,
      system: systemPrompt,
      messages: [{ role: "user", content: userPrompt }],
    });

    const textBlock = response.content.find((b) => b.type === "text");
    if (!textBlock || textBlock.type !== "text") {
      throw new Error("No text content in API response");
    }

    const raw = safeParseJSON(textBlock.text);
    return GenerateCaptionOutputSchema.parse(raw);
  } catch (error) {
    if (error instanceof z.ZodError) {
      throw new Error(
        `Response did not match expected schema: ${error.errors.map((e) => `${e.path.join(".")}: ${e.message}`).join(", ")}`
      );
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
