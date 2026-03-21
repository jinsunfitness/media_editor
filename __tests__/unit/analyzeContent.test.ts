/**
 * Unit tests for services/ai/analyzeContent.ts
 *
 * Focuses on the resolveImageSource URL-routing logic:
 *   - http://localhost:... → reads from disk and sends as base64 (never passes
 *                            the localhost URL to the Claude API, which would
 *                            reject it with "Only HTTPS URLs are supported")
 *   - http://127.0.0.1:... → same: reads from disk as base64
 *   - http://192.168.x.x:... → same: any non-HTTPS URL reads from disk
 *   - https://...          → passes URL directly (no disk read)
 *
 * This is the class of bug that produced the recurring
 * "analyzeContent: Invalid media URL: 400 Only HTTPS URLs are supported" error.
 * The tests also cover safeParseJSON (trailing text after JSON).
 *
 * Both the Anthropic client and fs/promises are fully mocked.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// ── Hoisted mocks ─────────────────────────────────────────────────────────────

const mocks = vi.hoisted(() => ({
  create:   vi.fn(),
  readFile: vi.fn(),
}));

vi.mock("@/services/ai/client", () => ({
  anthropic:     { messages: { create: mocks.create } },
  DEFAULT_MODEL: "claude-test",
}));

vi.mock("fs/promises", () => ({
  readFile: mocks.readFile,
}));

// ── Import after mocks ────────────────────────────────────────────────────────

import { analyzeContent } from "@/services/ai/analyzeContent";

// ── Fixtures ──────────────────────────────────────────────────────────────────

const VALID_ANALYSIS_JSON = JSON.stringify({
  content_type: "gym workout",
  setting:      "crowded gym floor, blue fluorescent lighting",
  mood:         "high-energy and competitive",
  subject:      "athlete mid-lift",
  time_of_day:  "artificial indoor light",
});

function makeApiResponse(text: string) {
  return {
    content: [{ type: "text", text }],
    stop_reason: "end_turn",
  };
}

// ── URL-routing tests (root cause of "Only HTTPS URLs are supported" errors) ──

describe("analyzeContent — resolveImageSource URL routing", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Default: fake image bytes on disk, valid JSON from API
    mocks.readFile.mockResolvedValue(Buffer.from("fake-image-bytes"));
    mocks.create.mockResolvedValue(makeApiResponse(VALID_ANALYSIS_JSON));
  });

  it("reads from disk for http://localhost URL — never passes it to Claude", async () => {
    await analyzeContent({
      mediaUrl:  "http://localhost:3000/uploads/photo.png",
      mediaType: "image",
    });

    // File must have been read from disk
    expect(mocks.readFile).toHaveBeenCalledWith(
      expect.stringContaining("uploads/photo.png")
    );

    // The image source sent to Claude must be base64, NOT the localhost URL
    const callArg = mocks.create.mock.calls[0][0];
    const imageBlock = callArg.messages[0].content.find(
      (b: { type: string }) => b.type === "image"
    );
    expect(imageBlock).toBeDefined();
    expect(imageBlock.source.type).toBe("base64");
    expect(imageBlock.source).not.toHaveProperty("url");
  });

  it("reads from disk for http://127.0.0.1 URL", async () => {
    await analyzeContent({
      mediaUrl:  "http://127.0.0.1:3000/uploads/photo.jpg",
      mediaType: "image",
    });

    expect(mocks.readFile).toHaveBeenCalledWith(
      expect.stringContaining("uploads/photo.jpg")
    );

    const callArg = mocks.create.mock.calls[0][0];
    const imageBlock = callArg.messages[0].content.find(
      (b: { type: string }) => b.type === "image"
    );
    expect(imageBlock.source.type).toBe("base64");
  });

  it("reads from disk for LAN IP URL (e.g. 192.168.x.x) — never passes it to Claude", async () => {
    await analyzeContent({
      mediaUrl:  "http://192.168.0.112:3000/uploads/photo.png",
      mediaType: "image",
    });

    expect(mocks.readFile).toHaveBeenCalledWith(
      expect.stringContaining("uploads/photo.png")
    );

    const callArg = mocks.create.mock.calls[0][0];
    const imageBlock = callArg.messages[0].content.find(
      (b: { type: string }) => b.type === "image"
    );
    expect(imageBlock).toBeDefined();
    expect(imageBlock.source.type).toBe("base64");
    expect(imageBlock.source).not.toHaveProperty("url");
  });

  it("passes https:// URL directly without reading from disk", async () => {
    await analyzeContent({
      mediaUrl:  "https://example.com/photo.jpg",
      mediaType: "image",
    });

    // No disk read
    expect(mocks.readFile).not.toHaveBeenCalled();

    // URL passed through as-is
    const callArg = mocks.create.mock.calls[0][0];
    const imageBlock = callArg.messages[0].content.find(
      (b: { type: string }) => b.type === "image"
    );
    expect(imageBlock.source.type).toBe("url");
    expect(imageBlock.source.url).toBe("https://example.com/photo.jpg");
  });

  it("infers correct MIME type from extension for localhost images", async () => {
    for (const [ext, mime] of [
      ["png",  "image/png"],
      ["jpg",  "image/jpeg"],
      ["jpeg", "image/jpeg"],
      ["webp", "image/webp"],
      ["gif",  "image/gif"],
    ] as const) {
      vi.clearAllMocks();
      mocks.readFile.mockResolvedValue(Buffer.from("bytes"));
      mocks.create.mockResolvedValue(makeApiResponse(VALID_ANALYSIS_JSON));

      await analyzeContent({
        mediaUrl:  `http://localhost:3000/uploads/photo.${ext}`,
        mediaType: "image",
      });

      const callArg = mocks.create.mock.calls[0][0];
      const imageBlock = callArg.messages[0].content.find(
        (b: { type: string }) => b.type === "image"
      );
      expect(imageBlock.source.media_type).toBe(mime);
    }
  });

  it("does not call readFile for video mediaType", async () => {
    await analyzeContent({
      mediaUrl:  "http://localhost:3000/uploads/video.mp4",
      mediaType: "video",
    });

    expect(mocks.readFile).not.toHaveBeenCalled();
  });
});

// ── JSON-parsing tests ────────────────────────────────────────────────────────

describe("analyzeContent — safeParseJSON with trailing text", () => {
  beforeEach(() => {
    mocks.readFile.mockResolvedValue(Buffer.from("fake-bytes"));
    vi.clearAllMocks();
  });

  it("succeeds with clean JSON", async () => {
    mocks.create.mockResolvedValue(makeApiResponse(VALID_ANALYSIS_JSON));

    const result = await analyzeContent({
      mediaUrl:  "http://localhost:3000/uploads/photo.png",
      mediaType: "image",
    });

    expect(result.content_type).toBe("gym workout");
    expect(result.mood).toBe("high-energy and competitive");
  });

  it("succeeds when Claude appends prose after the JSON", async () => {
    const withTrailing = VALID_ANALYSIS_JSON + "\n\nHope this helps!";
    mocks.readFile.mockResolvedValue(Buffer.from("fake-bytes"));
    mocks.create.mockResolvedValue(makeApiResponse(withTrailing));

    const result = await analyzeContent({
      mediaUrl:  "http://localhost:3000/uploads/photo.png",
      mediaType: "image",
    });

    expect(result.content_type).toBe("gym workout");
  });
});
