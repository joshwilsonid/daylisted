/**
 * Two emojis that fit an event's title, picked from keywords in it. Each keyword has a main
 * emoji and a second one, used when the title only matches one keyword. Shown before the title;
 * never stored, so renaming an event updates them and old events get them too.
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
  [['garden', 'gardening', 'plants', 'water'], '🌱', '🪴'],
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
  [['friend', 'friends', 'party', 'social', 'hangout', 'birthday'], '🎉', '🥳'],
  [['date', 'partner', 'wife', 'husband', 'girlfriend', 'boyfriend'], '❤️', '🌹'],
  [['dog', 'puppy'], '🐕', '🦴'],
  [['cat'], '🐈', '🐾'],
  [['church', 'pray', 'prayer', 'mosque', 'temple'], '🙏', '🕊️'],
  [['volunteer', 'volunteering', 'charity'], '🤲', '💚'],
]

const LOOKUP = new Map<string, [string, string]>()
for (const [words, main, second] of KEYWORDS) {
  for (const word of words) if (!LOOKUP.has(word)) LOOKUP.set(word, [main, second])
}

const FALLBACK: [string, string] = ['📌', '🗓️']
const STARTS_WITH_EMOJI = /^\p{Extended_Pictographic}/u

/** Two emojis for a title, or none when the title already starts with an emoji. */
export function titleEmojis(title: string): string {
  const trimmed = title.trim()
  if (!trimmed || STARTS_WITH_EMOJI.test(trimmed)) return ''
  const words = trimmed.toLowerCase().match(/[a-z0-9:]+(?:-[a-z0-9]+)*/g) ?? []
  const found: [string, string][] = []
  for (const word of words) {
    const match = LOOKUP.get(word) ?? LOOKUP.get(word.replace(/s$/, '')) ?? LOOKUP.get(word.replace(/-/g, ''))
    if (match && !found.some((item) => item[0] === match[0])) found.push(match)
  }
  const [first, second] = found
  if (first && second) return `${first[0]}${second[0]}`
  if (first) return `${first[0]}${first[1]}`
  return `${FALLBACK[0]}${FALLBACK[1]}`
}
