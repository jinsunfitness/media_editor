import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { generateCaption } from "@/services/ai/generateCaption";

const BodySchema = z.object({
  analysis: z.object({
    content_type: z.string(),
    mood: z.string(),
    style: z.string(),
    setting: z.string(),
  }),
  style: z.object({
    style: z.string().optional(),
    mood: z.string().optional(),
  }).passthrough().optional(),
  mode: z.enum(["normal", "viral"]).optional().default("normal"),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = BodySchema.safeParse(body);

    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
    }

    const { analysis, mode } = parsed.data;

    const result = await generateCaption({
      content_type: analysis.content_type,
      mood: analysis.mood,
      style: analysis.style,
      setting: analysis.setting,
      mode,
    });

    return NextResponse.json({
      caption: result.caption,
      hashtags: result.hashtags,
    });
  } catch (err) {
    console.error("[regenerate-caption]", err);
    return NextResponse.json({ error: "Regeneration failed" }, { status: 500 });
  }
}
