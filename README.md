# Daylisted

Desktop-first calendar for moving from inaction to action. Plan the day, log what actually happened, and use a local coach to start the next 10 minutes.

## Features

- Zoomable single-day timeline with 10-minute minimum blocks
- Separate Planned and Actual tracks
- Bottom voice agent for plans, logs, unstick coaching, and reflection
- Model picker for the local coach, Claude Sonnet 5.6, or GPT-6.2 Sol
- Typed fallback when the microphone is unavailable
- Daily reflection with planned vs actual minutes and completion rate
- Local persistence and a clearable sample day

The local coach works with no API key. A hosted model needs `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` on the server. The browser never sees the key.

## Run

```bash
npm install
npm run dev
```

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the folder layout, data model, and extension points.
