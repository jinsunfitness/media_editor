import { getViralModeMetrics } from "@/services/observability/viralModeLogger";

export async function GET() {
  const metrics = await getViralModeMetrics();
  return Response.json(metrics);
}
