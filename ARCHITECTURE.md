# Daylisted architecture

Daylisted is a desktop-first calendar for planned vs actual time. Calendar data stays in `localStorage`. A local parser and coach work with no API key. When `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` is set on the server, the composer can use Claude Sonnet 5.6 or GPT-6.2 Sol, and falls back to the local coach if a model call fails.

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
- `status`: `open`, `done`, or `skipped`
- `plannedBlockId`: set on an actual block when it logs a planned one
- `source`: `manual`, `parser`, `coach`, `sample`, or `log`

`DayReflection` stores the saved answers plus the planned/actual snapshot for that date.

`AppData` is the persisted document: blocks, reflections, zoom/snap settings, and sample-day flags.

Time is stored as integer minutes so 10/15/30/60 snapping stays simple. The timeline renders a full day and can zoom by changing pixels per minute.

## AI layer

The day view is a full-width calendar. The bottom of the screen is a chat composer: type a message, dictate with the mic, or start voice mode. `src/ai/agent.ts` classifies an utterance, then the bar calls `AiProvider`:

- `parseInput` — messy text → one planned or actual block
- `coachUnstick` — a stuck task → a 10-minute starter and a short breakdown
- `reflectionQuestions` — 2–3 prompts from the day’s summary

`createAiProvider()` returns `LocalAiProvider` when no hosted model is selected. That engine is deterministic and works offline.

When a server key is present, the browser calls `GET /api/model` and `POST /api/complete`. Those routes check the signed-in viewer, then call Anthropic or OpenAI. The key stays in the server environment. Prefer Anthropic when both keys are set; the composer can switch models, including back to the local coach.

`LlmAiProvider` asks the model for JSON and falls back to the local engine if the response is unusable. Do not put API keys in browser code or in `VITE_` variables.

Defaults, overridable with `ANTHROPIC_MODEL` and `OPENAI_MODEL`:

- Anthropic: `claude-sonnet-5-6`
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
