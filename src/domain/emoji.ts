import emojiWords from './emojiWords.json'

/**
 * Two emojis that fit an event's title, picked from keywords in it. Each keyword has a main
 * emoji and a second one, used when the title only matches one keyword. Shown before the title.
 * These are never stored, so renaming an event updates them and old events get them too; only ones
 * chosen by hand are (PlanItem.emoji), and those stay whatever the title.
 */
const KEYWORDS: [string[], string, string][] = [
  // Fitness and health
  [['gym', 'workout', 'weights', 'lift', 'training', 'crossfit'], '🏋️', '💪'],
  [['run', 'running', 'jog', 'jogging', '5k', '10k', 'marathon'], '🏃', '👟'],
  [['walk', 'walking', 'stroll', 'hike', 'hiking'], '🚶', '🌳'],
  [['yoga', 'stretch', 'stretching', 'pilates'], '🧘', '🌿'],
  [['meditate', 'meditation', 'mindful', 'mindfulness', 'breathe', 'breathing'], '🧘', '🕯️'],
  [['swim', 'swimming', 'pool'], '🏊', '💧'],
  [['bike', 'cycle', 'cycling', 'ride', 'spin'], '🚴', '🚲'],
  [['tennis', 'padel', 'squash', 'badminton'], '🎾', '🏸'],
  [['football', 'soccer'], '⚽', '🥅'],
  [['basketball'], '🏀', '🏆'],
  [['golf'], '⛳', '🏌️'],
  [['climb', 'climbing', 'boulder', 'bouldering'], '🧗', '⛰️'],
  [['doctor', 'gp', 'hospital', 'clinic', 'appointment', 'checkup', 'physio'], '🩺', '🏥'],
  [['dentist', 'teeth', 'dental'], '🦷', '🪥'],
  [['therapy', 'therapist', 'counselling', 'counseling'], '🛋️', '💬'],
  [['medicine', 'meds', 'pills', 'pharmacy'], '💊', '🩺'],
  [['sleep', 'nap', 'bed', 'bedtime', 'rest'], '😴', '🛏️'],
  [['shower', 'bath'], '🚿', '🧼'],
  [['haircut', 'hair', 'barber', 'salon'], '💇', '✂️'],
  // Food and drink
  [['breakfast', 'brunch'], '🥞', '☕'],
  [['lunch'], '🥪', '🍽️'],
  [['dinner', 'supper', 'restaurant'], '🍝', '🍽️'],
  [['meal', 'eat', 'food', 'snack'], '🍽️', '🥗'],
  [['cook', 'cooking', 'bake', 'baking', 'prep', 'recipe'], '🍳', '🥘'],
  [['coffee', 'espresso', 'latte', 'cafe'], '☕', '🥐'],
  [['tea'], '🍵', '🫖'],
  [['drinks', 'pub', 'bar', 'beer', 'wine', 'cocktail'], '🍻', '🥂'],
  [['groceries', 'grocery', 'supermarket'], '🛒', '🥦'],
  // Work
  [['meeting', 'meet', 'sync', 'standup', 'stand-up', 'huddle', 'catchup', 'catch-up', '1:1', 'one-on-one'], '🤝', '💬'],
  [['call', 'phone', 'ring', 'zoom', 'teams', 'video'], '📞', '💬'],
  [['email', 'emails', 'inbox', 'mail'], '📧', '📥'],
  [['slack', 'message', 'messages', 'chat', 'reply', 'replies'], '💬', '📱'],
  [['review', 'feedback', 'critique'], '🔍', '📝'],
  [['design', 'designs', 'mockup', 'wireframe', 'figma', 'ui', 'ux'], '🎨', '✏️'],
  [['code', 'coding', 'implementation', 'implement', 'build', 'develop', 'dev', 'debug', 'bug', 'bugs', 'fix', 'deploy', 'refactor', 'pr'], '💻', '🛠️'],
  [['app', 'apps', 'feature', 'features', 'product', 'prototype'], '📱', '✨'],
  [['deep', 'focus', 'focused', 'concentrate'], '🎯', '🧠'],
  [['plan', 'planning', 'roadmap', 'strategy', 'goals', 'priorities'], '🗺️', '🎯'],
  [['outline', 'draft', 'notes', 'note', 'write', 'writing', 'doc', 'docs', 'document', 'blog', 'article', 'journal', 'wrap-up'], '📝', '✍️'],
  [['report', 'analysis', 'analytics', 'metrics', 'data', 'spreadsheet', 'numbers'], '📊', '📈'],
  [['present', 'presentation', 'slides', 'deck', 'pitch', 'demo', 'talk'], '🎤', '📽️'],
  [['interview', 'hiring', 'candidate'], '🧑‍💼', '🤝'],
  [['client', 'customer', 'sales', 'lead', 'leads'], '🤝', '💼'],
  [['work', 'office', 'admin', 'tasks', 'task', 'project', 'projects'], '💼', '🗂️'],
  [['invoice', 'invoices', 'budget', 'finance', 'finances', 'tax', 'taxes', 'bank', 'bills', 'bill', 'pay', 'accounts'], '💷', '🧾'],
  [['research', 'investigate', 'explore'], '🔬', '🧠'],
  [['brainstorm', 'ideas', 'idea', 'ideation'], '💡', '🧠'],
  [['wrap', 'recap', 'retro', 'retrospective', 'reflect', 'reflection'], '🔁', '📝'],
  [['break', 'pause'], '☕', '🌤️'],
  [['deadline', 'due', 'submit', 'launch', 'ship', 'release'], '🚀', '⏰'],
  // Learning and hobbies
  [['study', 'learn', 'learning', 'course', 'class', 'lesson', 'homework', 'revision', 'revise', 'exam'], '📚', '🧠'],
  [['read', 'reading', 'book', 'books'], '📖', '☕'],
  [['podcast'], '🎧', '🎙️'],
  [['music', 'guitar', 'piano', 'practice', 'sing', 'band'], '🎵', '🎸'],
  [['draw', 'drawing', 'paint', 'painting', 'sketch', 'art'], '🎨', '🖌️'],
  [['photo', 'photos', 'photography'], '📷', '🖼️'],
  [['video', 'youtube', 'film', 'edit', 'editing'], '🎬', '🎞️'],
  [['game', 'games', 'gaming'], '🎮', '🕹️'],
  [['movie', 'cinema', 'tv', 'netflix', 'show'], '🍿', '🎬'],
  [['garden', 'gardening', 'plant', 'plants'], '🌱', '🪴'],
  [['water', 'watering'], '💧', '🪴'],
  [['language', 'spanish', 'french', 'german', 'duolingo'], '🗣️', '📚'],
  // Home and errands
  [['clean', 'cleaning', 'tidy', 'hoover', 'vacuum', 'chores'], '🧹', '🧽'],
  [['laundry', 'washing', 'ironing'], '🧺', '👕'],
  [['dishes'], '🍽️', '🧽'],
  [['shop', 'shopping', 'buy', 'errands', 'errand', 'pick', 'collect'], '🛍️', '🧾'],
  [['post', 'parcel', 'package', 'delivery'], '📦', '📮'],
  [['car', 'mot', 'garage', 'fuel', 'petrol'], '🚗', '⛽'],
  [['drive', 'driving', 'commute', 'travel', 'train', 'bus', 'tube'], '🚆', '🧭'],
  [['flight', 'fly', 'airport', 'trip', 'holiday', 'vacation', 'pack', 'packing'], '✈️', '🧳'],
  [['move', 'moving', 'house', 'home'], '🏠', '📦'],
  [['fix', 'repair', 'diy'], '🔧', '🛠️'],
  // People
  [['family', 'mum', 'mom', 'dad', 'parents', 'grandma', 'grandad'], '👨‍👩‍👧', '❤️'],
  [['kids', 'children', 'school', 'nursery', 'pickup', 'dropoff'], '🎒', '🧒'],
  [['christmas', 'xmas', 'festive', 'festivities', 'santa'], '🎄', '🎅'],
  [['friend', 'friends', 'party', 'social', 'hangout', 'birthday'], '🎉', '🥳'],
  [['date', 'partner', 'wife', 'husband', 'girlfriend', 'boyfriend'], '❤️', '🌹'],
  [['dog', 'puppy'], '🐕', '🦴'],
  [['cat'], '🐈', '🐾'],
  [['church', 'pray', 'prayer', 'mosque', 'temple'], '🙏', '🕊️'],
  [['volunteer', 'volunteering', 'charity'], '🤲', '💚'],
  // Everyday words the names of emojis don't cover
  [['present', 'presents', 'gift', 'gifts', 'wrapping'], '🎁', '🎀'],
  [['wedding', 'anniversary', 'engagement'], '💒', '💍'],
  [['wake', 'morning', 'alarm'], '🌅', '⏰'],
  [['evening', 'night', 'tonight'], '🌙', '✨'],
  [['routine', 'habit', 'habits', 'daily'], '🔁', '✅'],
  [['relax', 'unwind', 'chill', 'spa', 'massage', 'sauna'], '🧖', '🌿'],
  [['dressed', 'clothes', 'outfit', 'wardrobe', 'shirt', 'trousers', 'jeans'], '👕', '👖'],
  [['skincare', 'moisturise', 'moisturize', 'makeup', 'nails', 'shave', 'groom', 'grooming'], '🧴', '🪞'],
  [['vitamin', 'vitamins', 'supplements', 'protein'], '💊', '🥤'],
  [['health', 'healthy', 'fitness', 'wellbeing', 'wellness', 'weight', 'diet', 'exercise'], '💪', '🥗'],
  [['drink', 'hydrate', 'smoothie', 'juice'], '🥤', '💧'],
  [['pizza'], '🍕', '🧀'],
  [['sandwich', 'sandwiches'], '🥪', '🍽️'],
  [['ski', 'skiing', 'snowboard', 'snowboarding'], '⛷️', '🏔️'],
  [['snow', 'winter', 'sledge', 'sledging'], '⛄', '❄️'],
  [['beach', 'sunbathe', 'seaside', 'summer'], '🏖️', '☀️'],
  [['camp', 'camping', 'tent'], '🏕️', '⛺'],
  [['museum', 'gallery', 'exhibition', 'sightseeing'], '🏛️', '🖼️'],
  [['concert', 'gig', 'festival', 'theatre', 'theater', 'musical'], '🎫', '🎶'],
  [['dance', 'dancing', 'ballet'], '💃', '🎶'],
  [['match', 'sport', 'sports', 'tournament', 'league', 'race'], '🏟️', '🏆'],
  [['newyear', 'celebrate', 'celebration', 'fireworks'], '🎆', '🥂'],
  [['easter'], '🐣', '🥚'],
  [['halloween'], '🎃', '👻'],
  [['hotel', 'airbnb', 'hostel', 'accommodation'], '🏨', '🧳'],
  [['passport', 'visa', 'licence', 'license', 'id'], '🛂', '🪪'],
  [['suitcase', 'luggage'], '🧳', '👕'],
  [['flat', 'apartment', 'mortgage', 'rent', 'landlord', 'tenancy', 'keys'], '🏠', '🔑'],
  [['lawn', 'mow', 'grass', 'hedge', 'weeding'], '🌱', '🏡'],
  [['flower', 'flowers', 'bouquet'], '💐', '🌷'],
  [['bin', 'bins', 'rubbish', 'trash', 'garbage', 'declutter'], '🗑️', '♻️'],
  [['recycle', 'recycling'], '♻️', '🗑️'],
  [['organise', 'organize', 'sort', 'arrange', 'setup', 'install', 'assemble'], '🗂️', '🔧'],
  [['plumber', 'electrician', 'builder', 'handyman', 'maintenance', 'lightbulb', 'boiler'], '🔧', '💡'],
  [['insurance', 'renewal', 'renew', 'policy'], '🛡️', '📄'],
  [['money', 'save', 'savings', 'invest', 'investing', 'investment', 'pension', 'salary', 'payroll', 'income', 'revenue', 'profit'], '💰', '📈'],
  [['contract', 'contracts', 'legal', 'lawyer', 'solicitor', 'agreement', 'sign', 'signing', 'paperwork', 'form', 'forms', 'application', 'applications'], '📄', '🖊️'],
  [['job', 'jobs', 'career', 'cv', 'resume', 'portfolio', 'linkedin'], '💼', '📄'],
  [['website', 'site', 'web', 'online', 'seo', 'domain', 'homepage', 'landing', 'redesign'], '🌐', '💻'],
  [['business', 'startup', 'company', 'brand', 'branding', 'marketing', 'campaign', 'ads', 'growth', 'grow'], '📈', '💼'],
  [['newsletter', 'announcement', 'press', 'news'], '📰', '📣'],
  [['social', 'instagram', 'tiktok', 'twitter', 'facebook', 'content', 'reels'], '📱', '📣'],
  [['channel', 'thumbnail', 'thumbnails', 'vlog', 'livestream', 'stream', 'filming', 'footage'], '🎬', '🖼️'],
  [['script', 'scripts', 'scripting', 'essay', 'dissertation', 'thesis', 'chapter', 'novel', 'story', 'poem', 'letter', 'proposal', 'bid', 'bids', 'copy'], '📝', '📖'],
  [['record', 'recording', 'voiceover', 'audio', 'interviewing'], '🎙️', '🎧'],
  [['upload', 'publish', 'export', 'send', 'share'], '📤', '✅'],
  [['download', 'import', 'backup', 'storage'], '💾', '☁️'],
  [['password', 'passwords', 'security', 'login', 'privacy'], '🔐', '🔑'],
  [['laptop', 'computer', 'mac', 'software', 'update', 'upgrade', 'tech'], '💻', '⚙️'],
  [['print', 'printer', 'scan'], '🖨️', '📄'],
  [['charge', 'battery'], '🔋', '🔌'],
  [['test', 'testing', 'qa', 'experiment'], '🧪', '✅'],
  [['ai', 'claude', 'automation', 'automate', 'robot'], '🤖', '✨'],
  [['goal', 'target', 'objective', 'objectives', 'milestone', 'okr', 'okrs', 'kpi'], '🎯', '📈'],
  [['network', 'networking', 'event', 'events', 'conference', 'workshop', 'webinar', 'meetup'], '🎟️', '🤝'],
  [['onboarding', 'team', 'hr', 'manager', 'mentor', 'mentoring', 'coaching'], '👥', '💬'],
  [['decide', 'decision', 'choose', 'compare', 'options'], '🤔', '⚖️'],
  [['find', 'search', 'look', 'check', 'audit', 'inspect', 'proofread'], '🔍', '✅'],
  [['list', 'checklist', 'todo', 'to-do', 'schedule', 'agenda', 'calendar'], '📋', '✅'],
  [['chess', 'puzzle', 'boardgame', 'cards'], '♟️', '🧩'],
  [['lego', 'craft', 'crafts', 'knit', 'knitting', 'sew', 'sewing', 'crochet'], '🧶', '🧵'],
  [['vet', 'pet', 'pets'], '🐾', '🩺'],
  [['baby', 'newborn', 'nappy'], '👶', '🍼'],
  [['care', 'help', 'support'], '🤝', '❤️'],
  [['gratitude', 'thank', 'thanks', 'grateful'], '🙏', '💛'],
]

export const MAX_EMOJIS = 2

const LOOKUP = new Map<string, [string, string]>()
for (const [words, main, second] of KEYWORDS) {
  for (const word of words) if (!LOOKUP.has(word)) LOOKUP.set(word, [main, second])
}

const FALLBACK: [string, string] = ['📌', '🗓️']
const STARTS_WITH_EMOJI = /^\p{Extended_Pictographic}/u

/** A word without its ending, likeliest first: "cookies" → cookie, cooky; "baking" → bake, bak; "planned" → plan. */
function stems(word: string): string[] {
  const cut = (ending: string) => (word.endsWith(ending) && word.length - ending.length >= 3 ? word.slice(0, -ending.length) : null)
  const singular = [cut('s'), cut('es'), cut('ies') && `${cut('ies')}y`]
  const verb = [cut('ing'), cut('ed')].flatMap((stem) => (stem ? [`${stem}e`, stem, /(.)\1$/.test(stem) ? stem.slice(0, -1) : null] : []))
  return [...singular, ...verb].filter((stem): stem is string => Boolean(stem))
}

function lookUp(word: string): [string, string] | undefined {
  // "wrap-up" as a whole, then as one word, then its parts.
  const parts = word.includes('-') ? word.split('-') : []
  for (const form of [word, word.replace(/-/g, ''), ...stems(word), ...parts]) {
    const match = LOOKUP.get(form)
    if (match) return match
  }
  return undefined
}

const NAMED = new Map<string, string>(Object.entries(emojiWords))
/** The emoji for a thing, one or several of it. Verb endings stay: "rating" isn't about rats. */
function namedEmoji(word: string): string | undefined {
  return [word, word.replace(/s$/, ''), word.replace(/es$/, ''), word.replace(/ies$/, 'y')].map((form) => NAMED.get(form)).find(Boolean)
}

/** Two emojis for a title, or none when the title already starts with an emoji. */
export function titleEmojis(title: string): string {
  const trimmed = title.trim()
  if (!trimmed || STARTS_WITH_EMOJI.test(trimmed)) return ''
  const words = trimmed.toLowerCase().match(/[a-z0-9:]+(?:-[a-z0-9]+)*/g) ?? []
  const found: [string, string][] = []
  for (const word of words) {
    const match = lookUp(word)
    if (match && !found.some((item) => item[0] === match[0])) found.push(match)
  }
  // Nothing known: something with an emoji of its own ("Feed the fish").
  if (found.length === 0) {
    const named = [...new Set(words.flatMap((word) => namedEmoji(word) ?? []))]
    if (named.length) return named.slice(0, MAX_EMOJIS).join('')
  }
  const [first, second] = found
  if (first && second) return `${first[0]}${second[0]}`
  if (first) return `${first[0]}${first[1]}`
  return `${FALLBACK[0]}${FALLBACK[1]}`
}

/** The emojis before an activity: the ones chosen for it, or else ones that fit its title. */
export function emojisFor(title: string, chosen: string | undefined): string {
  return chosen ?? titleEmojis(title)
}

const IS_EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u
const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

/** Each emoji in some text, whole (families, flags and skin tones included); anything else is dropped. */
export function splitEmojis(text: string): string[] {
  return [...segmenter.segment(text)].map((part) => part.segment).filter((part) => IS_EMOJI.test(part))
}

/** An emoji to choose, with its name and other words that find it. */
export interface EmojiChoice {
  emoji: string
  name: string
  words: string[]
}

/** The ones Daylisted picks by itself: offered first, and there before the full set has loaded. */
const FAMILIAR = new Map<string, EmojiChoice>()
// The same emoji can be written with or without a "show as emoji" mark.
const plain = (emoji: string) => emoji.replaceAll('\ufe0f', '')
for (const [words, ...emojis] of [...KEYWORDS, [['pin', 'calendar'], ...FALLBACK] as [string[], string, string]]) {
  for (const emoji of emojis) {
    const known = FAMILIAR.get(plain(emoji))
    FAMILIAR.set(plain(emoji), { emoji, name: '', words: [...(known?.words ?? []), ...words] })
  }
}

let everything: Promise<EmojiChoice[]> | undefined
/** Every standard emoji, familiar ones first. Loaded only once the picker opens, as it's a big list. */
export function loadEmojis(): Promise<EmojiChoice[]> {
  everything ??= import('emojibase-data/en/data.json').then(({ default: data }) => {
    const all = new Map(FAMILIAR)
    for (const entry of data as { emoji: string; label: string; tags?: string[]; group?: number; version: number }[]) {
      // Not emojis by themselves (skin tones, letters of flags), or too new for many devices to show.
      if (entry.group === undefined || entry.group === 2 || entry.version > 16) continue
      const known = all.get(plain(entry.emoji))
      all.set(plain(entry.emoji), { emoji: known?.emoji ?? entry.emoji, name: entry.label, words: [...(known?.words ?? []), ...(entry.tags ?? [])] })
    }
    return [...all.values()]
  })
  // Offline or failed: try again the next time it opens.
  everything.catch(() => {
    everything = undefined
  })
  return everything
}

const wordsIn = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []

/** Emojis matching what's typed (every word of it), best first: by name, then by related words. Nothing typed: all of them. */
export function searchEmojis(text: string, choices: EmojiChoice[] = [...FAMILIAR.values()]): string[] {
  const typed = wordsIn(text)
  if (typed.length === 0) return text.trim() ? [] : choices.map((choice) => choice.emoji)
  const rankOf = (word: string, name: string[], related: string[]) => {
    // "presents" finds "present" too.
    const single = word.length > 3 ? word.replace(/s$/, '') : word
    if (name.includes(word) || name.includes(single)) return 0
    if (related.includes(word) || related.includes(single)) return 1
    if (name.some((entry) => entry.startsWith(single))) return 2
    return related.some((entry) => entry.startsWith(single)) ? 3 : -1
  }
  return choices
    .map((choice) => {
      const name = wordsIn(choice.name)
      const related = choice.words.flatMap(wordsIn)
      const ranks = typed.map((word) => rankOf(word, name, related))
      return { emoji: choice.emoji, rank: ranks.includes(-1) ? -1 : Math.max(...ranks) }
    })
    .filter((entry) => entry.rank >= 0)
    .sort((a, b) => a.rank - b.rank)
    .map((entry) => entry.emoji)
}
