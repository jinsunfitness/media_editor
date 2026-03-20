# AI Skills Reference

This document describes every AI-powered skill the system has, what it does, what it needs, and what it returns.

All skills are implemented as Claude API calls in `services/ai/`. Each skill validates its input and output with Zod schemas defined in `services/ai/schemas.ts`.

---

## Skill 1 — analyzeContent

**File:** `services/ai/analyzeContent.ts`
**Model:** claude-sonnet-4-6
**Max tokens:** 256

### What it does
Looks at a photo or video and produces a structured content analysis. This is the first step in every pipeline run and seeds all downstream decisions.

### Input
```typescript
{
  mediaUrl: string   // publicly accessible URL
  mediaType: "image" | "video"
}
```

> For video URLs, the URL is passed as text context — Claude does not process video natively. Analysis is based on the URL filename/context and any available metadata.

### Output
```typescript
{
  content_type: string   // e.g. "gym workout", "travel vlog", "portrait"
  setting:      string   // e.g. "sunlit kitchen, warm tones"
  mood:         string   // e.g. "calm and introspective", "raw energy"
  subject:      string   // e.g. "athlete mid-lift", "hands preparing food"
  time_of_day:  string   // e.g. "golden hour", "artificial indoor light"
}
```

### Caching
Result is cached in Redis by `mediaUrl`. Identical URLs skip the AI call entirely.

---

## Skill 2 — decideStyle

**File:** `services/ai/decideStyle.ts`
**Model:** claude-sonnet-4-6
**Max tokens:** 256

### What it does
Takes the content analysis and decides the overall editing direction — style, pacing, colour tone, and music style.

### Input
```typescript
{
  analysis:         ContentAnalysis   // output of analyzeContent
  mode?:            "normal" | "viral"
  userPreferences?: UserPreferences   // optional — soft bias from style memory
}
```

### Output
```typescript
{
  style:       "cinematic" | "energetic" | "aesthetic" | "minimal" | "vlog" | "hype"
  pacing:      "slow" | "medium" | "fast"
  color_tone:  "warm" | "cool" | "neutral" | "high_contrast"
  music_style: "chill" | "upbeat" | "dramatic" | "trendy"
  confidence:  number   // 0.0–1.0
  reason:      string   // one sentence explaining the decision
}
```

### Style guide (summary)

| Style | Best for | Pacing default |
|---|---|---|
| cinematic | Travel, portraits, narratives | slow |
| energetic | Sport, dance, adventure | fast |
| aesthetic | Lifestyle, fashion, food | medium |
| minimal | Architecture, product, art | slow |
| vlog | Day-in-life, behind-the-scenes | medium |
| hype | Gym, streetwear, drops | fast |

### Caching
Result is cached in Redis keyed by the content analysis hash. Same content → same style decision.

### Template override
When a `templateId` is passed to the pipeline, this skill is **bypassed entirely**. The template's preset determines the style — `templateToStyleDecision()` produces a synthetic output without any AI call.

### Viral Mode
Forces `energetic` or `hype` style, `fast` pacing, `high_contrast` colour, `upbeat` or `trendy` music.

---

## Skill 3 — generateEditPlan

**File:** `services/ai/generateEditPlan.ts`
**Model:** claude-sonnet-4-6
**Max tokens:** 512

### What it does
Translates a style decision into a concrete video edit plan — timing, transitions, effects, text overlays, and camera motion.

### Input
```typescript
{
  style:            StyleDecision   // output of decideStyle
  mode?:            "normal" | "viral"
  templateHints?:   { name: string, category: string, tags: string[] }
  userPreferences?: UserPreferences
}
```

### Output
```typescript
{
  clip_structure: Array<{
    start:  number   // seconds
    end:    number   // seconds
    type:   "intro" | "main" | "highlight" | "ending"
  }>                 // 3–5 segments
  transitions:    Array<"cut" | "fade" | "zoom">
  effects:        Array<"color_grade" | "slow_motion" | "blur_background" | "sharpen" | "glow">
  text_overlays:  Array<{ text: string, start: number, end: number }>  // max 3
  camera_motion:  "static" | "slow_zoom_in" | "slow_zoom_out" | "pan"
}
```

### Normal mode timing guide

| Pacing | Clip duration |
|---|---|
| slow | 4–8s |
| medium | 2–5s |
| fast | 0.5–2s |

### Viral Mode overrides
- All clips must be **1–3 seconds**
- At least one `zoom` transition required
- `color_grade` + `sharpen` are both mandatory in effects
- First text overlay must start between **0s and 1.5s**
- Overlay text uses curiosity-gap language ("wait for it", "this changes everything")

---

## Skill 4 — renderImage

**File:** `services/render/imageRenderer.ts`
**Engine:** Sharp (not Claude)

### What it does
Applies the edit plan to a still image using Sharp — colour grading, sharpening, blur, crop, text overlays.

### Input
```typescript
{
  imageUrl: string
  editPlan: EditPlan
  preset:   StylePreset
}
```

### Output
```typescript
{ url: string }   // URL of the rendered image
```

---

## Skill 5 — renderVideo

**File:** `services/render/videoRenderer.ts`
**Engine:** FFmpeg (not Claude)

### What it does
Clips, cuts, and applies effects to a video using the edit plan as a directive.

### Input
```typescript
{
  videoUrl: string
  editPlan: EditPlan
  preset:   StylePreset
}
```

### Output
```typescript
{ url: string }   // URL of the rendered video
```

---

## Skill 6 — generateCaption

**File:** `services/ai/generateCaption.ts`
**Model:** claude-sonnet-4-6
**Max tokens:** 512

### What it does
Writes an Instagram caption — hook, body, hashtags, and optional emojis — matched to the content type, mood, style, and setting.

### Input
```typescript
{
  content_type:     string
  mood:             string
  style:            string
  setting:          string
  mode?:            "normal" | "viral"
  userPreferences?: UserPreferences
}
```

### Output
```typescript
{
  caption:   string          // 1–3 sentences, strong hook
  hashtags:  string[]        // 5–10 tags, no # symbol, mixed reach levels
  emojis:    string[]        // 0–3 emojis
}
```

### Normal mode hook principles
- Start with action, feeling, or contradiction — not description
- Bad: "Had an amazing workout today"
- Good: "Left everything on the floor today."

### Viral Mode overrides
- Hook must hit emotion or curiosity in **first 4 words**
- Open-loop structure — end mid-thought or with a question
- Forbidden: descriptions of what's visible, sentences ending with a period, generic hype words

---

## Skill 7 — refineCaption

**File:** `services/ai/refineCaption.ts`
**Model:** claude-sonnet-4-6
**Max tokens:** 256

### What it does
A focused second pass on the caption — rewrites only the hook (first line) to make it sharper. Never adds length, hashtags, or emojis.

### Input
```typescript
{
  caption:          string
  mode?:            "normal" | "viral"
  userPreferences?: UserPreferences
}
```

### Output
```typescript
{ caption: string }   // full caption with refined hook
```

### Refinement techniques used
1. **Compression** — cut filler until every word earns its place
2. **Contrast** — create tension between two opposing ideas
3. **Specificity** — replace vague words with concrete ones
4. **Second-person** — pull the reader in ("you know that feeling…")
5. **Interruption** — start mid-thought

### Viral Mode
Pushes the hook further: must feel interrupted, not complete. Tests: would someone screenshot this line to send to a friend?

---

## Skill summary table

| Skill | Claude call | Cached | Viral override | User memory |
|---|---|---|---|---|
| analyzeContent | Yes | Yes (by URL) | No | No |
| decideStyle | Yes | Yes (by analysis) | Yes — forces hype/fast/high_contrast | Yes — soft bias |
| generateEditPlan | Yes | No | Yes — 1-3s clips, zoom, sharpen | Yes — soft bias |
| renderImage | No (Sharp) | No | No | No |
| renderVideo | No (FFmpeg) | No | No | No |
| generateCaption | Yes | No | Yes — hook rules, anti-patterns | Yes — soft bias |
| refineCaption | Yes | No | Yes — push hook harder | Yes — soft bias |

---

## User Style Memory

Not an AI skill itself, but a preference layer that injects context into skills 2, 3, 6, and 7.

**File:** `services/user/userStyleMemory.ts`

### What it learns

| User action | Signal |
|---|---|
| Selects template | Increments style, pacing, colour, music frequency maps |
| Enables viral mode | Weights hype/energetic/fast/high_contrast |
| Clicks regenerate | Counts dissatisfaction |
| Edits caption | Counts caption edit |

### How it influences AI
Appended to the system prompt of decideStyle, generateEditPlan, generateCaption, and refineCaption as a soft-bias paragraph:

```
USER STYLE MEMORY
This user has established preferences based on past behaviour:
- style: cinematic or aesthetic
- pacing: medium
- colour tone: warm
Bias your output toward these preferences unless the content strongly contradicts them.
```

Preferences are stored in PostgreSQL (`UserStylePreference`) and Redis-cached with a 30-minute TTL.
