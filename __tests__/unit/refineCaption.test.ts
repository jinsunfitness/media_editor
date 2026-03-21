/**
 * Unit tests for services/ai/refineCaption.ts
 *
 * Covers the recurring "Unexpected non-whitespace character after JSON"
 * failure mode: Claude returns valid JSON followed by trailing prose,
 * which the old greedy-regex fallback failed to strip correctly.
 *
 * The Anthropic client is fully mocked so no network calls are made.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Hoisted mocks ─────────────────────────────────────────────────────────────

const mocks = vi.hoisted(() => ({
  create: vi.fn(),
}));

vi.mock("@/services/ai/client", () => ({
  anthropic: { messages: { create: mocks.create } },
  DEFAULT_MODEL: "claude-test",
}));

// ── Import after mocks ────────────────────────────────────────────────────────

import { refineCaption } from "@/services/ai/refineCaption";

// ── Fixtures ──────────────────────────────────────────────────────────────────

const INPUT = {
  caption: "Had an amazing workout today.",
  mode: "normal" as const,
};

const VALID_REFINED_JSON = JSON.stringify({
  caption: "Left everything on the floor.",
});

function makeApiResponse(text: string) {
  return {
    content: [{ type: "text", text }],
    stop_reason: "end_turn",
  };
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe("refineCaption — trailing text after JSON (root cause of production error)", () => {
  beforeEach(() => vi.clearAllMocks());

  it("succeeds when response is clean JSON", async () => {
    mocks.create.mockResolvedValue(makeApiResponse(VALID_REFINED_JSON));

    const result = await refineCaption(INPUT);
    expect(result.caption).toBe("Left everything on the floor.");
  });

  it("succeeds when Claude appends explanation prose after the JSON", async () => {
    // This is the exact failure mode seen in production:
    //   position 162, line 4 column 1 — text after the closing brace.
    const withTrailingProse = `{
  "caption": "Left everything on the floor."
}

Note: I used compression to remove filler words and added specificity.`;

    mocks.create.mockResolvedValue(makeApiResponse(withTrailingProse));

    const result = await refineCaption(INPUT);
    expect(result.caption).toBe("Left everything on the floor.");
  });

  it("succeeds when trailing prose itself contains braces", async () => {
    // Greedy regex '\{[\s\S]*\}' would extend to the last '}' in the note,
    // producing broken JSON. The brace-depth extractor must stop at the
    // matching close of the first object.
    const withBracesInTrailingText = `{
  "caption": "Left everything on the floor."
}

Note: used technique {compression} — removed filler words.`;

    mocks.create.mockResolvedValue(makeApiResponse(withBracesInTrailingText));

    const result = await refineCaption(INPUT);
    expect(result.caption).toBe("Left everything on the floor.");
  });

  it("succeeds when caption value itself contains braces", async () => {
    // Brace-depth counter must respect string literals so that '{' / '}'
    // inside a JSON string value do not throw off the depth tracking.
    const withBracesInValue = JSON.stringify({
      caption: "Results: {incredible} — couldn't feel my legs.",
    });

    mocks.create.mockResolvedValue(makeApiResponse(withBracesInValue));

    const result = await refineCaption(INPUT);
    expect(result.caption).toBe("Results: {incredible} — couldn't feel my legs.");
  });

  it("throws when response contains no JSON at all", async () => {
    mocks.create.mockResolvedValue(
      makeApiResponse("I am unable to refine this caption.")
    );

    await expect(refineCaption(INPUT)).rejects.toThrow();
  });
});

describe("refineCaption — markdown fence stripping", () => {
  beforeEach(() => vi.clearAllMocks());

  it("parses JSON inside ```json fences", async () => {
    const fenced = `\`\`\`json\n${VALID_REFINED_JSON}\n\`\`\``;
    mocks.create.mockResolvedValue(makeApiResponse(fenced));

    const result = await refineCaption(INPUT);
    expect(result.caption).toBe("Left everything on the floor.");
  });

  it("parses JSON inside plain ``` fences", async () => {
    const fenced = `\`\`\`\n${VALID_REFINED_JSON}\n\`\`\``;
    mocks.create.mockResolvedValue(makeApiResponse(fenced));

    const result = await refineCaption(INPUT);
    expect(result.caption).toBe("Left everything on the floor.");
  });
});
