// Makes src/domain/emojiWords.json: things named by a standard emoji ("pizza", "castle") and that emoji.
// Run after updating emojibase-data: node scripts/emoji-words.mjs
import { writeFileSync } from 'node:fs'
import data from 'emojibase-data/en/data.json' with { type: 'json' }

// Animals, food, places, activities and objects. Faces, people, symbols and flags match titles badly.
const GROUPS = new Set([3, 4, 5, 6, 7])
// Words in those names that say little by themselves, or mean something else in a title.
const VAGUE = new Set(
  `and with without of the for from over into behind open opened closed set new old time hand hands face button up down full half
  high low hot cold big small large long short white black red blue green yellow orange purple brown grey gray pink light dark
  first second third quarter last one two three four five six seven eight nine ten twelve thirty oclock sign mark level back front
  heavy double single round empty crossed rolled fast slow left right mail safety control station place person people man woman
  world map file index card box crystal game flat ring call receiver bright dim increasing decreasing chart line pot bowl leaf
  hole horizontal vertical spiral ball balls head heads made top part body fresh cut sliced spring roll closed raised lowered
  oncoming incoming outgoing outbox inbox tray style japanese chinese moai nazar hamsa identification no non wheel flying
  evergreen deciduous fallen maple nib link links linked chains piece pieces good evil lucky eight hundred pointing field
  service showing goal drop drops done not off page pager pick pistol bomb bullet slot way ram rat root ray scale saw speed score
  note notes hook hump jack joker kick lady leg label liquid love machine magic medium meridians military motor national nest
  net nose office optical pan pawn performing playing pole popping pouring post pound prints pump racing rail ringed rock
  running satellite seat shallow shell slide slash soft stars steaming stone stuffed suit suspension swirl tear test tilted
  track trap traffic utility viewing voltage waning wave waxing wing wings billed capped facing fluttering framed frames
  folding glowing heeled hatching motorized articulated adhesive convenience decorative derelict department leafless leafy
  clinking curl dividers electric engine ground guide balance board bolt broken bubble cane chain classical cover crescent
  custard cyclone drum ear fan fly fork fortune gear handle ledger lime locked manual mount nut oil pin pine plate roller
  roasted ruler shaved square store straight straw sweet tabs tube tower wedge american admission aerial arrow done ceremony
  stop wind sound volume muted speaker loud mobile vibration reminder beating active custom shooting rescue worker`.split(/\s+/),
)

const best = new Map()
for (const { emoji, label, group, version, order } of data) {
  if (!GROUPS.has(group) || version > 16) continue
  const words = label.toLowerCase().match(/\p{L}+/gu) ?? []
  words.forEach((word, index) => {
    if (word.length < 3 || VAGUE.has(word)) return
    // The whole name, then its last word ("tennis racket"), then any other.
    const rank = words.length === 1 ? 0 : index === words.length - 1 ? 1 : 2
    const known = best.get(word)
    if (!known || rank < known.rank || (rank === known.rank && order < known.order)) best.set(word, { emoji, rank, order })
  })
}
const sorted = [...best].sort(([a], [b]) => (a < b ? -1 : 1)).map(([word, { emoji }]) => [word, emoji])
writeFileSync(new URL('../src/domain/emojiWords.json', import.meta.url), `${JSON.stringify(Object.fromEntries(sorted), null, 1)}\n`)
console.log(`${sorted.length} words`)
