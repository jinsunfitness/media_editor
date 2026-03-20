import { type NextRequest } from "next/server";
import { getTemplateById } from "@/services/templates/templateService";

// ── GET /api/templates/[id] ────────────────────────────────────────────────────

export async function GET(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const template = await getTemplateById(params.id);
    if (!template) {
      return Response.json({ error: "Template not found" }, { status: 404 });
    }
    if (!template.isPublic) {
      return Response.json({ error: "Template not found" }, { status: 404 });
    }
    return Response.json({ template });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load template";
    return Response.json({ error: message }, { status: 500 });
  }
}
