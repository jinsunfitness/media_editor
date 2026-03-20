import { NextRequest } from "next/server";
import { z } from "zod";
import { updatePreferencesFromAction } from "@/services/user/userStyleMemory";
import { prisma } from "@/services/db/prisma";

const BodySchema = z.object({
  userId: z.string().min(1),
  type: z.enum(["template_select", "viral_mode", "regenerate", "caption_edit"]),
  metadata: z.record(z.unknown()).optional().default({}),
});

export async function POST(req: NextRequest) {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Validation failed", details: parsed.error.flatten().fieldErrors }, { status: 422 });
  }

  const { userId, type, metadata } = parsed.data;

  // Persist event for audit trail
  await prisma.userEvent.create({
    data: { userId, type, metadata },
  });

  // Update aggregated preferences
  // Build typed action from raw event
  let action: Parameters<typeof updatePreferencesFromAction>[1];
  switch (type) {
    case "template_select":
      action = {
        type:        "template_select",
        style:       (metadata.style as string) ?? "cinematic",
        pacing:      (metadata.pacing as string | undefined),
        colorTone:   (metadata.colorTone as string | undefined),
        musicStyle:  (metadata.musicStyle as string | undefined),
      };
      break;
    case "viral_mode":
      action = { type: "viral_mode", on: Boolean(metadata.on) };
      break;
    case "regenerate":
      action = { type: "regenerate" };
      break;
    case "caption_edit":
    default:
      action = { type: "caption_edit" };
  }

  await updatePreferencesFromAction(userId, action);

  return Response.json({ ok: true }, { status: 200 });
}
