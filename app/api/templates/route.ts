import { type NextRequest } from "next/server";
import { listTemplates } from "@/services/templates/templateService";

// ── GET /api/templates ─────────────────────────────────────────────────────────
// Returns all public templates.
// Optional query params:
//   ?category=gym          filter by category (case-insensitive)
//   ?style=energetic       filter by style enum value

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const category = searchParams.get("category") ?? undefined;
  const style    = searchParams.get("style")    ?? undefined;

  try {
    const templates = await listTemplates({ category, style });
    return Response.json({ templates });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load templates";
    return Response.json({ error: message }, { status: 500 });
  }
}
