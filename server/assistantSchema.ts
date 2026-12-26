/**
 * The JSON shape the calendar assistant must reply in. Claude is held to it with
 * structured output; the browser still checks every field before changing anything.
 */
const nullable = (schema: Record<string, unknown>) => ({ anyOf: [schema, { type: 'null' }] })

export const ASSISTANT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['reply', 'actions'],
  properties: {
    reply: { type: 'string' },
    actions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['type', 'id', 'track', 'date', 'title', 'startTime', 'durationMinutes', 'status', 'notes', 'parent', 'priority', 'fixed'],
        properties: {
          type: { type: 'string', enum: ['add', 'update', 'delete', 'schedule', 'unschedule', 'plan_add', 'plan_update', 'plan_done', 'plan_day'] },
          id: nullable({ type: 'string' }),
          track: nullable({ type: 'string', enum: ['planned', 'actual'] }),
          date: nullable({ type: 'string', format: 'date' }),
          title: nullable({ type: 'string' }),
          startTime: nullable({ type: 'string' }),
          durationMinutes: nullable({ type: 'integer' }),
          status: nullable({ type: 'string', enum: ['planned', 'done', 'cancelled'] }),
          notes: nullable({ type: 'string' }),
          parent: nullable({ type: 'string' }),
          priority: nullable({ type: 'integer' }),
          fixed: nullable({ type: 'boolean' }),
        },
      },
    },
  },
} as const

const step = (inner?: Record<string, unknown>) => ({
  type: 'object',
  additionalProperties: false,
  required: inner ? ['title', 'minutes', 'steps'] : ['title', 'minutes'],
  properties: {
    title: { type: 'string' },
    minutes: { type: 'integer' },
    ...(inner ? { steps: { type: 'array', items: inner } } : {}),
  },
})

/** Insights: how to improve each activity, from the user's answers. */
export const IMPROVE_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['activities'],
  properties: {
    activities: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'summary', 'tips'],
        properties: {
          id: { type: 'string' },
          summary: { type: 'string' },
          tips: { type: 'array', items: { type: 'string' } },
        },
      },
    },
  },
}

/** Subtasks for the Plan tab's "Use AI": up to two levels below the activity being broken down. */
export const BREAKDOWN_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['steps'],
  properties: {
    steps: { type: 'array', items: step(step()) },
  },
}
