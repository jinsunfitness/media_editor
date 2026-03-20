import { NextRequest } from "next/server";
import { getJobRecord } from "@/services/db/jobStore";

// ── GET /api/process-media/:jobId ─────────────────────────────────────────────
// Poll this endpoint until status is "done" or "failed".
//
// Responses:
//   200  { jobId, status: "pending" | "processing", mediaUrl, createdAt, updatedAt }
//   200  { jobId, status: "done",    result: PipelineResult, ... }
//   200  { jobId, status: "failed",  error: string, ... }
//   404  { error: "Job not found" }

export async function GET(
  _req: NextRequest,
  { params }: { params: { jobId: string } }
) {
  const { jobId } = params;

  let record;
  try {
    record = await getJobRecord(jobId);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to read job";
    return Response.json({ error: message }, { status: 503 });
  }

  if (!record) {
    return Response.json({ error: "Job not found" }, { status: 404 });
  }

  return Response.json(record);
}
