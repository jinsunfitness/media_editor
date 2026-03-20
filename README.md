# media_editor

AI-powered photo and video editor for social media. Upload media, get a cinematic edit + viral-optimised caption — personalised to your style over time.

---

## What it does

1. **Upload** a photo or video (or paste a URL)
2. **Choose** a style template or let the AI decide
3. **Toggle Viral Mode** to optimise for engagement
4. **Receive** an edited media file + Instagram caption + hashtags
5. The system **learns your preferences** over time and silently biases future outputs

---

## Architecture

```
Browser (Next.js)
    │
    ▼
POST /api/process-media
    │  resolves viralMode flag, fetches user preferences, enqueues job
    ▼
BullMQ Queue (Redis)
    │
    ▼
Worker (mediaWorker.ts)
    │
    ├── analyzeContent        Claude vision — content type, mood, setting
    ├── decideStyle           Claude — pick style/pacing/colour (or template override)
    ├── generateEditPlan      Claude — clip structure, transitions, effects, overlays
    ├── renderImage/Video     Sharp / FFmpeg — apply the edit plan
    ├── generateCaption       Claude — Instagram caption + hashtags
    └── refineCaption         Claude — sharpen the hook
```

All Claude calls are enhanced by two optional layers appended to the system prompt:
- **Viral Mode addendum** — mandates fast cuts, high-contrast grade, curiosity-gap hooks
- **User Style Memory addendum** — soft bias toward the user's learned preferences

---

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 14 (App Router), Tailwind CSS |
| AI | Anthropic Claude (claude-sonnet-4-6) |
| Queue | BullMQ + Redis |
| Database | PostgreSQL via Prisma ORM |
| Image editing | Sharp |
| Video editing | FFmpeg |
| Observability | Redis counters + `/api/metrics/viral-mode` |

---

## Project structure

```
app/
  (home)/
    page.tsx                  Main UI — upload, viral toggle, template picker, result
    components/
      TemplateSelector.tsx    Template marketplace UI
  api/
    process-media/            POST (enqueue) + GET /[jobId] (poll)
    templates/                GET list + GET /[id]
    metrics/viral-mode/       GET viral mode usage stats
    user/events/              POST event tracking for style memory

components/
  Uploader.tsx                File/URL input
  JobProgress.tsx             Polling + progress display
  ResultCard.tsx              Rendered media + caption editor
  CaptionEditor.tsx           Inline caption editing

pipeline/
  processMedia.ts             Orchestrates all AI + render steps

services/
  ai/                         Claude service functions + prompts + schemas
  queue/                      BullMQ setup + job types
  db/                         Prisma singleton + job store
  styles/                     Style presets (6 presets as JSON)
  templates/                  Template service + Prisma queries
  render/                     Image (Sharp) + video (FFmpeg) renderers
  cache/                      Redis cache for analysis + style decisions
  observability/              Viral mode counters
  user/                       User style memory service

workers/
  mediaWorker.ts              BullMQ worker process (run separately)

prisma/
  schema.prisma               Template, UserStylePreference, UserEvent models
  seed.ts                     12 seed templates (2 per style)
```

---

## Setup

### Prerequisites

- Node.js 18+
- PostgreSQL
- Redis
- An [Anthropic API key](https://console.anthropic.com)

### 1. Clone and install

```bash
git clone https://github.com/jinsunfitness/media_editor
cd media_editor
npm install
```

### 2. Environment variables

```bash
cp .env.example .env
```

Edit `.env`:

```env
ANTHROPIC_API_KEY=sk-ant-...
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/media_editor
REDIS_URL=redis://localhost:6379
```

### 3. Database

```bash
createdb media_editor
npx prisma migrate dev --name init
npx prisma db seed
```

### 4. Run

```bash
# Terminal 1 — Next.js
npm run dev

# Terminal 2 — BullMQ worker
npx tsx workers/mediaWorker.ts
```

Open [http://localhost:3000](http://localhost:3000).

---

## API reference

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/process-media` | Enqueue a job |
| `GET` | `/api/process-media/[jobId]` | Poll job status |
| `POST` | `/api/regenerate-caption` | Regenerate caption only |
| `GET` | `/api/templates` | List templates (`?category=&style=`) |
| `GET` | `/api/templates/[id]` | Get a single template |
| `GET` | `/api/metrics/viral-mode` | Viral mode usage stats |
| `POST` | `/api/user/events` | Track a user action |

### POST /api/process-media

```json
{
  "mediaUrl": "https://...",
  "mediaType": "image" | "video",
  "viralMode": true,
  "templateId": "optional-template-id",
  "userId": "optional-user-id"
}
```

### POST /api/user/events

```json
{
  "userId": "user-123",
  "type": "template_select" | "viral_mode" | "regenerate" | "caption_edit",
  "metadata": { "style": "cinematic", "pacing": "slow" }
}
```

---

## Viral Mode

When enabled, all Claude calls receive additional system prompt addendums:

- **decideStyle** — forces energetic/hype style, fast pacing, high contrast
- **generateEditPlan** — mandates 1–3s clips, zoom transitions, `color_grade` + `sharpen` effects, attention-grabbing text overlay in the first 1.5s
- **generateCaption** — rewrites for shares/saves, open-loop hooks, specific anti-patterns banned
- **refineCaption** — pushes the hook further toward curiosity-gap language

Usage metrics available at `GET /api/metrics/viral-mode`.

---

## User Style Memory

The system learns from user behaviour without any explicit configuration:

| User action | Signal captured |
|---|---|
| Selects a template | Increments style, pacing, colour, music frequencies |
| Toggles viral mode on | Weights toward hype/energetic/fast/high_contrast |
| Clicks regenerate | Counts dissatisfaction signal |
| Edits a caption | Counts caption edit signal |

Preferences are stored in `UserStylePreference` (PostgreSQL), cached in Redis (30min TTL), and injected as a soft-bias addendum into all four AI prompt chains on the next job.

---

## Deployment

See the [deployment guide](https://github.com/jinsunfitness/media_editor#deployment) for full instructions using Vercel + Railway + Supabase + Upstash.

---

## Licence

MIT
