import { NextRequest } from "next/server";
import { z } from "zod";
import { mediaQueue } from "@/services/queue/mediaQueue";
import { createJobRecord } from "@/services/db/jobStore";
import { getUserPreferences } from "@/services/user/userStyleMemory";
import { recordViralModeStart } from "@/services/observability/viralModeLogger";

// ── Request schema ─────────────────────────────────────────────────────────────

const RequestBodySchema = z.object({
  mediaUrl:   z.string().url("mediaUrl must be a valid URL"),
  mediaType:  z.enum(["image", "video"]).optional().default("image"),
  // Accept either the typed enum or the boolean convenience flag
  mode:       z.enum(["normal", "viral"]).optional(),
  viralMode:  z.boolean().optional(),
  templateId: z.string().optional(),
  userId:     z.string().optional(),
});

// ── POST /api/process-media ────────────────────────────────────────────────────
// Enqueues a job and returns a jobId the client can poll.

export async function POST(req: NextRequest) {
  // ── 1. Parse body ────────────────────────────────────────────────────────────
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json(
      { error: "Request body must be valid JSON" },
      { status: 400 }
    );
  }

  // ── 2. Validate input ────────────────────────────────────────────────────────
  const parsed = RequestBodySchema.safeParse(body);
  if (!parsed.success) {
    return Response.json(
      {
        error: "Validation failed",
        details: parsed.error.flatten().fieldErrors,
      },
      { status: 422 }
    );
  }

  // ── 2b. Resolve mode — viralMode boolean takes priority over mode string ──────
  const { mediaUrl, mediaType, viralMode, templateId, userId } = parsed.data;
  const mode: "normal" | "viral" = viralMode === true
    ? "viral"
    : (parsed.data.mode ?? "normal");

  // ── 2c. Fetch user preferences if userId was provided ────────────────────────
  const userPreferences = userId
    ? (await getUserPreferences(userId).catch(() => null))
    : null;

  // ── 3. Enqueue job ───────────────────────────────────────────────────────────
  try {
    const job = await mediaQueue.add("process", {
      mediaUrl,
      mediaType,
      mode,
      templateId,
      userId,
      ...(userPreferences ? { userPreferences } : {}),
    });
    await createJobRecord(job.id!, mediaUrl);

    // Fire-and-forget viral mode observability counter
    if (mode === "viral") {
      recordViralModeStart().catch(() => {});
    }

    return Response.json(
      { jobId: job.id, status: "pending" },
      { status: 202 }
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to enqueue job";
    return Response.json({ error: message }, { status: 503 });
  }
}
