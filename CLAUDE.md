# CLAUDE.md — Instructions for Claude Code

This file tells Claude Code how to work effectively in this repository.

---

## Testing requirements (mandatory)

**No changes may be pushed to GitHub without passing tests.**

Every commit that changes application code must include or update both unit tests and E2E tests. Run the full suite before committing:

```bash
npm run test          # Vitest unit tests
npm run test:e2e      # Playwright E2E tests
# or both together:
npm run test:all
```

Rules:
- Unit tests live in `__tests__/unit/` and use Vitest + `vi.hoisted()` for mocks.
- E2E tests live in `e2e/` and use Playwright (requires `npm run dev` running).
- A passing CI gate requires both suites green.
- New AI service functions → unit test in `__tests__/unit/`.
- New API routes or UI behaviour → E2E test in `e2e/homepage.spec.ts`.
- **Every bug fix or code change must include tests that cover the specific change.** A change without tests will not be committed.
- **Run `npm run test:all` before every git commit. Fix all failures before committing.** No exceptions.

---

## Project overview

Next.js 14 (App Router) + BullMQ + Redis + PostgreSQL. An AI photo/video editor that runs a multi-step Claude pipeline to analyse media, decide style, generate an edit plan, render the output, and write a social caption.

The **worker** (`workers/mediaWorker.ts`) must be running separately from the Next.js server. It is not a serverless function — it is a persistent long-running process.

---

## Running the project locally

```bash
# Install
npm install

# Database — run once
npx prisma migrate dev
npx prisma db seed

# Terminal 1
npm run dev

# Terminal 2
npx tsx workers/mediaWorker.ts
```

Required env vars: `ANTHROPIC_API_KEY`, `DATABASE_URL`, `REDIS_URL`

---

## Architecture rules

### 1. Zod schemas are the source of truth

All AI service inputs and outputs are validated with Zod in `services/ai/schemas.ts`. When adding or changing a field:
1. Update the schema in `schemas.ts` first
2. The TypeScript type is inferred automatically (`z.infer<typeof ...>`)
3. Update the service function to destructure the new field
4. Update call sites in `pipeline/processMedia.ts`

### 2. Prompt addendum pattern — never fork prompts

Viral Mode and User Style Memory inject behaviour by **appending strings** to the system prompt, not by creating separate prompt variants. This keeps the base prompts clean and the delta auditable.

```typescript
const systemPrompt =
  SYSTEM_PROMPT +
  (mode === "viral" ? viralModeAddendums.X : "") +
  buildUserPreferenceAddendum(userPreferences);
```

All addendums are in `services/ai/prompts.ts`. New behavioural modes should follow this pattern — do not create new prompt keys unless adding a completely new AI function.

### 3. Each AI service file must declare its prompt constants at module level

```typescript
const { system: SYSTEM_PROMPT, user: USER_PROMPT_TEMPLATE } = prompts.functionName.v1;
```

Referencing `SYSTEM_PROMPT` without this assignment is a runtime bug that silently passes `undefined` to the API.

### 4. Pipeline step failures are non-fatal by default

`runStep()` in `pipeline/processMedia.ts` catches errors and returns `null`. The pipeline continues and returns whatever it has. Do not throw from inside a `runStep` callback unless the failure should abort the entire job.

### 5. Redis operations are always fire-and-forget outside the queue

Viral mode counters, user preference cache writes, and analysis cache writes all use `.catch(() => {})` patterns. A Redis failure must never fail a job.

### 6. Template path bypasses AI style decisions entirely

When `templateId` is set, `decideStyle` is skipped. `templateToStyleDecision()` builds a synthetic `StyleDecision` and `getPresetById()` retrieves the preset directly. `resolvePreset()` (which uses AI to nudge the preset) is not called on the template path.

### 7. `viralMode: boolean` vs `mode: "viral"`

The public API (`POST /api/process-media`) accepts both. The route bridges them:
```typescript
const mode = viralMode === true ? "viral" : (parsed.data.mode ?? "normal");
```
Internally the pipeline always uses `mode: "normal" | "viral"`. Do not add a third mode value without updating all schemas and addendum guards.

---

## File responsibilities

| File | Do | Do not |
|---|---|---|
| `services/ai/schemas.ts` | Add/change input+output shapes | Add business logic |
| `services/ai/prompts.ts` | Add addendums, tweak prompt copy | Add service logic |
| `services/ai/*.ts` | Call Claude, validate, return typed result | Change prompt copy here |
| `pipeline/processMedia.ts` | Orchestrate steps, pass flags and prefs | Add AI logic here |
| `workers/mediaWorker.ts` | Pass all job data fields to `processMedia` | Add pipeline logic here |
| `services/user/userStyleMemory.ts` | Read/write preferences | Call AI services |
| `prisma/schema.prisma` | Define models | Skip `npx prisma migrate dev` after changes |

---

## Database changes

After editing `prisma/schema.prisma`, always run:

```bash
npx prisma migrate dev --name describe_your_change
npx prisma generate
```

Never edit the generated client directly. The seed file is `prisma/seed.ts` — run with `npx prisma db seed`.

---

## Style conventions

- **TypeScript** throughout — no `any`, prefer `unknown` where type is genuinely unknown
- **Zod** for all external data validation (API inputs, AI responses)
- Imports use the `@/` alias for project root
- No default exports from service files — named exports only
- Component files use default exports (Next.js convention)
- Tailwind for all styling — no CSS modules or inline style objects

---

## Key dependencies

| Package | Purpose |
|---|---|
| `@anthropic-ai/sdk` | Claude API client |
| `bullmq` | Job queue (uses Redis) |
| `ioredis` | Redis client |
| `@prisma/client` | PostgreSQL ORM |
| `sharp` | Image rendering |
| `zod` | Schema validation |

---

## Things to avoid

- Do not read `.env` directly — use `process.env.X` and let Next.js load it
- Do not call `prisma` in the worker without the singleton from `services/db/prisma.ts`
- Do not add `console.log` to hot paths — use the `Logger` interface passed to `processMedia`
- Do not commit `.env` — it is gitignored
- Do not push `node_modules/` or `.next/` — both are gitignored
