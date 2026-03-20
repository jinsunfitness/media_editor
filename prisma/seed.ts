/**
 * Prisma seed — populates the template marketplace with the initial template set.
 *
 * Run:  npx prisma db seed
 * (requires "prisma": { "seed": "ts-node prisma/seed.ts" } in package.json)
 */

import { PrismaClient, TemplateStyle } from "@prisma/client";

const prisma = new PrismaClient();

const TEMPLATES: Array<{
  name: string;
  description: string;
  thumbnailUrl: string;
  category: string;
  style: TemplateStyle;
  presetId: string;
  tags: string[];
}> = [
  // ── Cinematic ──────────────────────────────────────────────────────────────
  {
    name: "Sunset Wanderer",
    description: "Slow, wide, cinematic travel edits. Made for golden-hour footage with dramatic skies and sweeping landscapes.",
    thumbnailUrl: "/thumbnails/template_01_sunset_wanderer.jpg",
    category: "travel",
    style: TemplateStyle.cinematic,
    presetId: "preset_01",
    tags: ["travel", "adventure", "landscape", "golden-hour", "cinematic"],
  },
  {
    name: "Urban Stories",
    description: "Documentary-style city edits. Street photography and urban moments with a moody, film-noir palette.",
    thumbnailUrl: "/thumbnails/template_02_urban_stories.jpg",
    category: "street",
    style: TemplateStyle.cinematic,
    presetId: "preset_01",
    tags: ["street", "urban", "documentary", "moody", "city"],
  },

  // ── Energetic ──────────────────────────────────────────────────────────────
  {
    name: "Beast Mode",
    description: "High-intensity gym edits. Fast cuts, beat-synced transitions, high-contrast colour grading built for lifting content.",
    thumbnailUrl: "/thumbnails/template_03_beast_mode.jpg",
    category: "gym",
    style: TemplateStyle.energetic,
    presetId: "preset_02",
    tags: ["gym", "fitness", "workout", "motivation", "strength"],
  },
  {
    name: "Summer Vibes",
    description: "Bright, punchy, fun. Outdoor summer content with saturated colours and upbeat energy.",
    thumbnailUrl: "/thumbnails/template_04_summer_vibes.jpg",
    category: "lifestyle",
    style: TemplateStyle.energetic,
    presetId: "preset_02",
    tags: ["summer", "outdoor", "fun", "lifestyle", "travel"],
  },

  // ── Aesthetic ──────────────────────────────────────────────────────────────
  {
    name: "Golden Hour",
    description: "Warm, dreamy lifestyle edits. Soft tones, gentle pacing, and a curated glow for fashion and portrait content.",
    thumbnailUrl: "/thumbnails/template_05_golden_hour.jpg",
    category: "lifestyle",
    style: TemplateStyle.aesthetic,
    presetId: "preset_03",
    tags: ["lifestyle", "fashion", "aesthetic", "portrait", "warm"],
  },
  {
    name: "Food Mood",
    description: "Mouthwatering food content with rich warm tones, close-up texture shots, and a slow, sensory rhythm.",
    thumbnailUrl: "/thumbnails/template_06_food_mood.jpg",
    category: "food",
    style: TemplateStyle.aesthetic,
    presetId: "preset_03",
    tags: ["food", "cooking", "aesthetic", "restaurant", "recipe"],
  },

  // ── Minimal ────────────────────────────────────────────────────────────────
  {
    name: "Clean Drop",
    description: "Stripped-back product showcases. Neutral tones, whitespace, and clean cuts that let the product speak.",
    thumbnailUrl: "/thumbnails/template_07_clean_drop.jpg",
    category: "product",
    style: TemplateStyle.minimal,
    presetId: "preset_04",
    tags: ["product", "brand", "minimal", "ecommerce", "launch"],
  },
  {
    name: "Space & Light",
    description: "Architectural and interior photography. Geometric compositions, natural light, and meditative pacing.",
    thumbnailUrl: "/thumbnails/template_08_space_light.jpg",
    category: "architecture",
    style: TemplateStyle.minimal,
    presetId: "preset_04",
    tags: ["architecture", "interior", "design", "space", "minimal"],
  },

  // ── Vlog ───────────────────────────────────────────────────────────────────
  {
    name: "Day In My Life",
    description: "Warm, authentic, relatable. Perfect for day-in-the-life content — handheld feel, natural colour, talking-to-camera moments.",
    thumbnailUrl: "/thumbnails/template_09_day_in_my_life.jpg",
    category: "lifestyle",
    style: TemplateStyle.vlog,
    presetId: "preset_05",
    tags: ["vlog", "dayinthelife", "lifestyle", "casual", "authentic"],
  },
  {
    name: "Behind The Scenes",
    description: "Raw, behind-the-scenes content for creators, studios, and events. Unpolished on purpose — realness sells.",
    thumbnailUrl: "/thumbnails/template_10_bts.jpg",
    category: "creative",
    style: TemplateStyle.vlog,
    presetId: "preset_05",
    tags: ["bts", "behindthescenes", "creative", "studio", "process"],
  },

  // ── Hype ───────────────────────────────────────────────────────────────────
  {
    name: "Street Drops",
    description: "Loud streetwear and drop culture edits. High contrast, aggressive cuts, and trendy sound design for hype moments.",
    thumbnailUrl: "/thumbnails/template_11_street_drops.jpg",
    category: "streetwear",
    style: TemplateStyle.hype,
    presetId: "preset_06",
    tags: ["streetwear", "fashion", "drops", "hype", "culture"],
  },
  {
    name: "Gym Grind",
    description: "Motivational gym content with max energy. Faster than Beast Mode — for the athletes who never slow down.",
    thumbnailUrl: "/thumbnails/template_12_gym_grind.jpg",
    category: "gym",
    style: TemplateStyle.hype,
    presetId: "preset_06",
    tags: ["gym", "grind", "motivation", "beast", "hype", "fitness"],
  },
];

async function main() {
  console.log("Seeding templates…");

  // Upsert so re-running the seed is idempotent (matches on name)
  for (const template of TEMPLATES) {
    const result = await prisma.template.upsert({
      where: {
        // Use a unique constraint on name for idempotent seeding.
        // In a real app with user-generated templates, name would not be unique.
        // For the built-in set, it's safe.
        id: template.name.toLowerCase().replace(/\s+/g, "-"),
      },
      update: {
        description: template.description,
        thumbnailUrl: template.thumbnailUrl,
        category:     template.category,
        style:        template.style,
        presetId:     template.presetId,
        tags:         template.tags,
      },
      create: {
        id:           template.name.toLowerCase().replace(/\s+/g, "-"),
        ...template,
        isPublic:     true,
        isPaid:       false,
        usageCount:   0,
      },
    });
    console.log(`  ✓ ${result.name} (${result.style})`);
  }

  console.log(`Done — ${TEMPLATES.length} templates seeded.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
