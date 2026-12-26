# Daylisted architecture

Daylisted is a desktop-first calendar for planned vs actual time. Calendar data stays in `localStorage`. A local parser and coach work with no API key. When `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` is set on the server, the composer can use Claude Opus 5.6 or GPT-6.2 Sol, and falls back to the local coach if a model call fails.

## Folder layout

```
src/
  domain/          Core types, time math, block helpers, day stats, sample seed
  storage/         Persistence adapter (localStorage today)
  ai/              Provider interface, local parser/coach, hosted-model client
  state/           React hook that owns app data and user actions
  ui/              Timeline, coach panel, reflection view, editors
  App.tsx          Shell that switches Day and Reflect modes
api/               Published host routes: model status and completions
server/            Keyed model calls, request checks, and the Vite dev middleware
cursor/            Signed-in viewer helper for the published app
```

Keep new features inside these boundaries. UI should call `useCalendar` or the AI provider; it should not parse dates or write storage itself.

## Core data model

`TimeBlock` is the unit of the day:

- `date`: `YYYY-MM-DD`
- `track`: `planned` or `actual`
- `startMinutes` / `durationMinutes`: minutes from midnight; duration is at least 10
- `status`: `open`, `in_progress`, `done`, or `skipped` (shown as Planned, In progress, Done, Cancelled)
- `plannedBlockId`: set on an actual block that copies a planned one. Ticking a planned block no longer makes a copy; it only sets `status` to `done`. Older copies may still exist, and the Reflect metrics skip them so time is not counted twice.
- `source`: `manual`, `parser`, `coach`, `sample`, `log`, or `assistant`

The Reflect tab's dashboard (`src/ui/InsightsDashboard.tsx`) reads `rangeInsights` (`src/domain/insights.ts`): completion, time done, time still planned, cancellations, streak, done time per day, top activities and part of day, for the viewed day or the 7 or 30 days ending on it.

Each `TimeBlock` can hold `improve`, the answer to “How can the experience be improved?” in its notes. The Insights tab groups the answers by activity (`src/domain/improve.ts`). With a hosted model, `AiProvider.improve` (`src/ai/improve.ts`) writes the summaries while the tab is open, and again only when an activity's answers change; they are kept in `daylisted.improvements`, outside the undo history. Without one, or if the call fails, `localImprovement` works them out from the words used.

Time spent comes from what was done on the calendar (`src/domain/history.ts`): each Plan row shows its total, and the details panel lists every past time with its length, notes and what to do better.

`DayReflection` stores the saved answers plus the planned/actual snapshot for that date.

`AppData` is the persisted document: blocks, reflections, zoom/snap settings, and sample-day flags.

Time is stored as integer minutes so 10/15/30/60 snapping stays simple. The timeline renders a full day and can zoom by changing pixels per minute.

## AI layer

The chat sits at the bottom of the left sidebar: type a message, dictate with the mic, or start voice mode. No conversation is shown: each change, answer or question appears as a notification (`src/ui/Notices.tsx`). Changes have an Undo, and questions stay up until answered or dismissed.

**With a hosted model selected**, every message goes to `AiProvider.assist` (`src/ai/assistant.ts`). It sends the model the instructions, today's date and time, the events from the day before to a week ahead (each with a short id such as `e3`), up to the last 12 messages (kept in memory only) and the new message. The model replies with `{reply, actions}`, where each action adds, updates or deletes an event. `parseAssistantReply` checks every field and drops anything it can't trust, such as an unknown id or an impossible time. `applyAssistantActions` (`src/domain/assistantActions.ts`) makes the changes and records what Undo needs; each reply that changed the calendar gets its own notification with Undo, which reverses only that reply. If the request fails, nothing changes. With Anthropic, the reply is held to `server/assistantSchema.ts` with structured output.

**With the local coach**, `src/ai/agent.ts` classifies an utterance, then the bar calls `AiProvider`:

Whatever the prompt adds is a step (level 3). Its goal and milestone aren't known, so `src/domain/unknown.ts` files it under Unknown › Unknown, which disappear once empty. If a step with the same name is already in the Plan, `fileByTitle` moves it there.

- `parseInput` — messy text → one planned or actual block
- `coachUnstick` — a stuck task → a 10-minute starter and a short breakdown
- `reflectionQuestions` — 2–3 prompts from the day’s summary

`createAiProvider()` returns `LocalAiProvider` when no hosted model is selected. That engine is deterministic and works offline.

When a server key is present, the browser calls `GET /api/model` and `POST /api/complete`. Those routes check the signed-in viewer, then call Anthropic or OpenAI. The key stays in the server environment. Prefer Anthropic when both keys are set; the composer can switch models, including back to the local coach.

For `parseInput`, `coachUnstick` and `reflectionQuestions`, `LlmAiProvider` asks the model for JSON and falls back to the local engine if the response is unusable. Anthropic calls go through `@anthropic-ai/sdk` with server-side refusal fallbacks (`fallbacks: "default"`). Keys can come from the shell or from a git-ignored `.env.local`, which `vite.config.ts` loads for the server only. Do not put API keys in browser code or in `VITE_` variables.

Defaults, overridable with `ANTHROPIC_MODEL` and `OPENAI_MODEL`:

- Anthropic: `claude-opus-5-6`
- OpenAI: `gpt-6.2-sol`

## Persistence

`src/storage/localStorageAdapter.ts` loads and saves `daylisted.v1`. If that key is missing and an older `dayline.v1` document is present, it copies that document into `daylisted.v1` and removes the old key. On first open it seeds today with a realistic sample day. **Clear sample** removes those blocks and does not seed again. **Load sample** restores them.

To move to SQLite, IndexedDB, or a server, replace the adapter and keep the `AppData` shape. A future Tauri/Electron wrap can keep the same UI and swap storage for a local database.

## Where to extend

- **Timeline interactions:** `src/ui/DayTimeline.tsx` and `src/domain/blocks.ts`
- **Natural language:** `src/ai/localParser.ts`
- **Coaching tone:** `src/ai/localCoach.ts`
- **Desktop wrap:** point Tauri or Electron at the Vite build; hosted models still need the `/api` routes
- **Real LLM:** set `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` on the server

## Run

```bash
npm install
npm run dev
npm test
npm run build
```
