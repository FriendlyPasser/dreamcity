// Resident letters (#81). Presentation only: triggered by things the city already did, never touching
// mood, money, growth or the sim RNG. Auto addresses and surnames are computed, not stored as a table;
// each letter keeps the resolved text, the day, and where to look.
import { WATER, ZONE_OF, housesPeople, type Building, type City } from './core'
import { shopOf, hasShop } from './shops'
import { cityNames, cn, mixInt, nameSeed, type Address, type CityNames } from './names'
import { CAL_START, monthOf, seasonOf, weatherOf } from './seasons'
import { gateRoutes } from './traffic'
import type { Analysis, SimState } from './sim'
import { NEED_RAMP, needRamp } from './chains'
import { importShare } from './goods'

export type LetterTrigger = 'park' | 'shop' | 'snow' | 'commute' | 'food' | 'bridge' | 'transit' | 'cutoff' | 'wish' | 'needs' | 'hiring' | 'imports'
export type Letter = {
 id: string
 trigger: LetterTrigger
 day: number
 at: number
 building: number
 from: string
 body: string
 read: boolean
}

export const MAILBOX_CAP = 12, LETTERS_PER_MONTH = 2
export const FOOD_COOLDOWN = 60, COMMUTE_COOLDOWN = 60, CUTOFF_COOLDOWN = 90
export const COMMUTE_MIN = 8, COMMUTE_RISE = 2, FOOD_SHORT = .85
// #103 step 5. hiring: a workshop or tech park still filling up (occupancy under HIRING_OCC) within WALK tiles of a home whose
// workers have no job or a commute of HIRING_COMMUTE minutes or more; once per workplace. imports: a road network whose shops
// sell daily goods mostly brought from outside (over IMPORTS_SHARE), at most once every IMPORTS_COOLDOWN days.
export const HIRING_OCC = .9, WALK = 6, HIRING_COMMUTE = 15, IMPORTS_SHARE = .5, IMPORTS_COOLDOWN = 120, HIRING_LOOK = 32

// Surnames in Chinese characters, in the same handbook tone as the street names. No given names, no kana.
export const SURNAMES = [
 '小林', '佐仓', '青木', '川岛', '高木', '西村', '桐山', '松本',
 '水野', '原田', '藤本', '石川', '森野', '青山', '远藤', '中川',
 '橘', '杉山', '村田', '浜野',
]

// Three or more lines per trigger. Short, quiet, no exclamation, no urging. ${shop} is filled for shop letters.
export const LETTER_COPY: Record<LetterTrigger, string[]> = {
 park: [
  '街口的公园开了。午饭后可以走过去坐一会儿。',
  '新公园的椅子还带着木头的气味。傍晚有人在那里看书。',
  '家附近多了一片绿地。小孩子已经开始在边上跑。',
 ],
 shop: [
  '街角新开了「${shop}」。路过的时候，会不小心走慢一点。',
  '「${shop}」的灯昨天亮了。早上能听见店门打开的声音。',
  '新开的「${shop}」，傍晚去人已经不少。明天想早一点出门。',
  '今天的风里有面包的味道。新开的那家店，傍晚去就卖完了。明天想早一点出门。',
 ],
 snow: [
  '入冬后的第一场雪。窗台上的盆花，叶子上停着细细的白。',
  '今年的第一场雪。路上的脚印还很少，早晨比往常更静。',
  '醒来看见下雪了。屋檐底下站了一会儿，手有点凉。',
 ],
 commute: [
  '上班的路比以前长了一些。回来的时候，窗边已经暗了。',
  '回家要多走一段。晚饭会晚一点，不过路上的灯还亮着。',
  '通勤变长了。车里能看见别的街区的树，也算一件小事。',
 ],
 food: [
  '附近的店今天没有菜了。晚饭只好简单一点。',
  '想买的东西货架是空的。明天再去看看。',
  '这条街上的食物不太够。厨房里的米，得省着吃。',
 ],
 bridge: [
  '桥修好了。回家的路短了一点，可以多看一会儿夕阳。',
  '河上的桥通了。以前要绕路的地方，现在能听见水声。',
  '新的桥今天有人走过去。对岸的灯，晚上看得更近。',
 ],
 transit: [
  '公交今天开始跑了。站台上已经有人在对时刻。',
  '第一次坐到了车上。窗边的风比走路时更凉快。',
  '这条线通了。去稍远一点的地方，也不用提前那么久出门。',
 ],
 // A wish that came true (#82). Each wish kind has its own thank-you line (wishes.ts); these are the plain fallbacks.
 wish: [
  '那件小小的心愿，好像真的实现了。谢谢。',
  '想要的东西出现在了街上。路过的时候，会多看一眼。',
  '原来说出来的话，会有人听见。今天的风很舒服。',
 ],
 // #103 step 2: a city saved before daily goods and appliances, while their penalty ramps in (needRamp). Once.
 needs: [
  '最近大家说起想换新家具。城里的店，开始进日用品和电器了。',
  '楼里有人买了新的电饭锅。听说以后，城里的店都会卖这些了。',
  '想添一张书桌。店里说，木头和零件要慢慢运来。不急，可以等一等。',
 ],
 // #103 step 5: a workshop or tech park nearby is hiring, and someone in this home could walk there.
 hiring: [
  '工坊在招人。走路就能到，想去试试。',
  '街口的厂房贴了招工的纸。不用挤车，早上可以多睡一会儿。',
  '听说附近的工坊缺人手。下班的时候，路过看了一眼。',
 ],
 // #103 step 5: the shops' daily goods come mostly from outside.
 imports: [
  '家具店的木头，今天是从城外运来的。价钱贵了一点。',
  '想买一张小凳子。店里说，木头要等城外的货车。',
  '新书架是城外运来的。搬上楼的时候，邻居帮了一把。',
 ],
 cutoff: [
  '这条街还没有接到城外的路。隔壁的空房子，窗帘一直没有挂上。',
  '路在街口就断了。搬家的车，大概还进不来。',
  '这条街还是尽头。晚上特别安静，像是在等什么。',
 ],
}

const NEW_TRIGGERS: LetterTrigger[] = ['needs', 'snow', 'bridge', 'transit', 'park', 'shop', 'hiring']
const PROBLEM_TRIGGERS: LetterTrigger[] = ['food', 'commute', 'cutoff', 'imports']

export const winterId = (day: number) => {
 const m = monthOf(day)
 if (m !== 11 && m > 1) return null
 const year = Math.floor((day + CAL_START) / 360)
 return m <= 1 ? year - 1 : year
}

export function isFirstSnow(day: number) {
 if (seasonOf(day) !== 'winter' || weatherOf(day, 'winter') !== 'snow') return false
 for (let d = day - 1; d >= 0 && winterId(d) === winterId(day); d--) {
  if (weatherOf(d, 'winter') === 'snow') return false
 }
 return true
}

export const bridgeCount = (city: City) => {
 let n = 0
 for (let i = 0; i < city.terrain.length; i++) if (city.terrain[i] === WATER && city.roads[i]) n++
 return n
}

const hasLine = (s: SimState) => s.lines.some(l => l.stops.length >= 2)
// Workplaces that write a hiring letter (#103 step 5): workshops and tech parks.
const hires = (b: Building) => ZONE_OF[b.kind] === 3 || ZONE_OF[b.kind] === 7

export function worldMailKeys(city: City, s: SimState): string[] {
 const keys: string[] = [`bridges:${bridgeCount(city)}`]
 if (hasLine(s)) keys.push('transit')
 for (const b of city.buildings.values()) {
  if (b.kind === 'park') keys.push(`park:${b.id}`)
  else if (hasShop(b.kind)) keys.push(`shop:${b.id}`)
  else if (hires(b)) keys.push(`hiring:${b.id}`)
 }
 return keys
}

/** Mark the current world as already known, so a loaded or demo city does not flood the mailbox with old news. */
export function primeMailbox(city: City, s: SimState) {
 const seen = new Set(s.mailSeen)
 for (const k of worldMailKeys(city, s)) seen.add(k)
 s.mailSeen = [...seen]
 s.mailBorn = 1
}

export function signLine(addr: Address, surname: string) {
 const chomeable = /町$/.test(addr.street) && !/通$/.test(addr.street)
 const place = chomeable ? `${addr.street}${cn(addr.chome)}丁目` : addr.street
 return `${place} · ${surname}`
}

export const surnameOf = (seed: number, id: number) => SURNAMES[mixInt(seed, id) % SURNAMES.length]

const occupied = (b: Building) => (b.occ ?? 1) > .2

function residents(city: City, names: CityNames) {
 return [...city.buildings.values()]
  .filter(b => housesPeople(ZONE_OF[b.kind]) && occupied(b) && names.addr.has(b.id))
  .sort((a, b) => a.id - b.id)
}

function nearestResident(city: City, names: CityNames, x: number, y: number) {
 const list = residents(city, names)
 if (!list.length) return null
 let best = list[0], bestD = Infinity
 for (const b of list) {
  const d = Math.abs((b.x + b.w / 2) - x) + Math.abs((b.y + b.d / 2) - y)
  if (d < bestD || (d === bestD && b.id < best.id)) { best = b; bestD = d }
 }
 return best
}

function pickResident(city: City, names: CityNames, seed: number, salt: number, x?: number, y?: number) {
 if (x !== undefined && y !== undefined) return nearestResident(city, names, x, y)
 const list = residents(city, names)
 if (!list.length) return null
 return list[mixInt(seed, salt) % list.length]
}

function fillBody(trigger: LetterTrigger, seed: number, salt: number, shop?: string) {
 let lines = LETTER_COPY[trigger]
 if (trigger === 'shop' && !shop?.includes('面包')) lines = lines.filter(l => !l.includes('面包的味道'))
 const line = lines[mixInt(seed, salt) % lines.length]
 return shop ? line.replaceAll('${shop}', shop) : line
}

type Draft = { trigger: LetterTrigger; subject: string; x: number; y: number; shop?: string; writerHint?: number }

function lastLetterDay(s: SimState, trigger: LetterTrigger, subject?: string) {
 let d = -1e9
 for (const l of s.letters) if (l.trigger === trigger && (subject === undefined || l.id.endsWith(`:${subject}`))) d = Math.max(d, l.day)
 return d
}

function monthCount(s: SimState, day: number) {
 const m = Math.floor(day / 30)
 return s.letters.filter(l => Math.floor(l.day / 30) === m).length
}

function seenHas(s: SimState, key: string) { return s.mailSeen.includes(key) }

function draftsFor(city: City, s: SimState, a: Analysis, names: CityNames): Draft[] {
 const n = city.size, seed = nameSeed(city), out: Draft[] = []
 const w = winterId(s.day)
 if (s.needsFrom > -NEED_RAMP && needRamp(s) < 1 && !seenHas(s, 'needs') && (s.daily.need > 0 || s.appl.need > 0)) {
  const b = pickResident(city, names, seed, s.day + 5)
  if (b) out.push({ trigger: 'needs', subject: 'needs', x: b.x, y: b.y, writerHint: b.id })
 }
 if (w !== null && isFirstSnow(s.day) && !seenHas(s, `snow:${w}`)) {
  const b = pickResident(city, names, seed, s.day)
  if (b) out.push({ trigger: 'snow', subject: `snow:${w}`, x: b.x, y: b.y })
 }
 const bridges = bridgeCount(city)
 const prevB = s.mailSeen.reduce((m, k) => k.startsWith('bridges:') ? Math.max(m, Number(k.slice(8)) || 0) : m, 0)
 if (bridges > prevB) {
  let bx = 0, by = 0
  for (let i = 0; i < city.terrain.length; i++) if (city.terrain[i] === WATER && city.roads[i]) { bx = i % n; by = (i / n) | 0; break }
  out.push({ trigger: 'bridge', subject: `bridges:${bridges}`, x: bx, y: by })
 }
 if (hasLine(s) && !seenHas(s, 'transit')) {
  const stop = [...city.buildings.values()].find(b => b.kind === 'stop')
  const x = stop ? stop.x : n / 2, y = stop ? stop.y : n / 2
  out.push({ trigger: 'transit', subject: 'transit', x, y })
 }
 const parks = [...city.buildings.values()].filter(b => b.kind === 'park').sort((p, q) => p.id - q.id)
 for (const b of parks) if (!seenHas(s, `park:${b.id}`)) out.push({ trigger: 'park', subject: `park:${b.id}`, x: b.x, y: b.y })
 const shops = [...city.buildings.values()].filter(b => hasShop(b.kind)).sort((p, q) => p.id - q.id)
 for (const b of shops) if (!seenHas(s, `shop:${b.id}`)) {
  out.push({ trigger: 'shop', subject: `shop:${b.id}`, x: b.x, y: b.y, shop: names.shops.get(b.id) || shopOf(b)?.name })
 }
 if (s.food.need > 0 && s.food.fed < FOOD_SHORT && s.day - lastLetterDay(s, 'food') >= FOOD_COOLDOWN) {
  const hungry = residents(city, names).find(b => (a.supply[b.y * n + b.x] >= 0 && a.supply[b.y * n + b.x] < FOOD_SHORT))
  const b = hungry ?? pickResident(city, names, seed, s.day + 11)
  if (b) out.push({ trigger: 'food', subject: 'food', x: b.x, y: b.y, writerHint: b.id })
 }
 // #103 step 5: a workplace still filling up, and a home within walking distance whose workers would gain from it.
 const homesJob = a.traffic?.employment.homes
 // At most HIRING_LOOK workplaces a day, so a big city with many workshops still filling up stays cheap.
 const seen = homesJob ? new Set(s.mailSeen) : null
 const open = seen ? [...city.buildings.values()].filter(b => hires(b) && (b.occ ?? 1) < HIRING_OCC && !seen.has(`hiring:${b.id}`)).sort((p, q) => p.id - q.id).slice(0, HIRING_LOOK) : []
 const homes = open.length ? residents(city, names) : []
 for (const w of open) {
  const cx = w.x + w.w / 2, cy = w.y + w.d / 2
  const near = homes.find(b => {
   if (Math.abs(b.x + b.w / 2 - cx) + Math.abs(b.y + b.d / 2 - cy) > WALK + (w.w + b.w) / 2) return false
   const h = homesJob!.get(b.id)
   return !!h && (h.jobless > 0 || (isFinite(h.minutes) && h.minutes >= HIRING_COMMUTE))
  })
  if (near) { out.push({ trigger: 'hiring', subject: `hiring:${w.id}`, x: near.x, y: near.y, writerHint: near.id }); break }
 }
 // #103 step 5: shops selling daily goods mostly brought from outside. Signed by a home in that network that wants them.
 const daily = a.daily
 if (daily && s.day - lastLetterDay(s, 'imports') >= IMPORTS_COOLDOWN) {
  const gi = daily.groups.findIndex(g => g.sold >= 1 && importShare(g) > IMPORTS_SHARE)
  const b = gi < 0 ? undefined : residents(city, names).find(b => daily.group.get(b.id) === gi && (daily.role.get(b.id)?.need ?? 0) > 0)
  if (b) out.push({ trigger: 'imports', subject: 'imports', x: b.x, y: b.y, writerHint: b.id })
 }
 const prev = s.history.length >= 2 ? s.history[s.history.length - 2].commute : s.history.at(-1)?.commute
 if (prev !== undefined && s.commute >= COMMUTE_MIN && s.commute >= prev + COMMUTE_RISE && s.day - lastLetterDay(s, 'commute') >= COMMUTE_COOLDOWN) {
  const b = pickResident(city, names, seed, s.day + 7)
  if (b) out.push({ trigger: 'commute', subject: 'commute', x: b.x, y: b.y, writerHint: b.id })
 }
 const routes = gateRoutes(city)
 for (const street of names.streets.list) {
  if (street.tiles.every(i => routes.dist[i] < 0)) {
   const key = `cutoff:${street.anchor}:${street.axis}`
   if (s.day - lastLetterDay(s, 'cutoff', `${street.anchor}:${street.axis}`) < CUTOFF_COOLDOWN) continue
   if (s.letters.some(l => l.trigger === 'cutoff' && l.id.includes(`:${key}`))) continue
   const on = residents(city, names).filter(b => names.addr.get(b.id)?.anchor === street.anchor && names.addr.get(b.id)?.axis === street.axis)
   const b = on[0] ?? pickResident(city, names, seed, street.anchor, street.x0, street.y0)
   if (b) out.push({ trigger: 'cutoff', subject: key, x: b.x, y: b.y, writerHint: b.id })
  }
 }
 const rank = (t: LetterTrigger) => {
  const i = NEW_TRIGGERS.indexOf(t)
  return i >= 0 ? i : 10 + PROBLEM_TRIGGERS.indexOf(t)
 }
 out.sort((p, q) => rank(p.trigger) - rank(q.trigger) || p.subject.localeCompare(q.subject))
 return out
}

function writeDraft(city: City, s: SimState, names: CityNames, d: Draft): Letter | null {
 const seed = nameSeed(city)
 const writer = d.writerHint ? city.buildings.get(d.writerHint) ?? pickResident(city, names, seed, s.day, d.x, d.y)
  : pickResident(city, names, seed, mixInt(s.day, d.subject.length), d.x, d.y)
 if (!writer) return null
 const addr = names.addr.get(writer.id)
 if (!addr) return null
 const from = signLine(addr, surnameOf(seed, writer.id))
 const body = fillBody(d.trigger, seed, mixInt(s.day, writer.id), d.shop)
 const at = writer.y * city.size + writer.x
 return { id: `${s.day}:${d.subject}`, trigger: d.trigger, day: s.day, at, building: writer.id, from, body, read: false }
}

function accept(s: SimState, letter: Letter, seenKey: string) {
 s.letters = [...s.letters, letter].slice(-MAILBOX_CAP)
 if (!s.mailSeen.includes(seenKey)) s.mailSeen = [...s.mailSeen, seenKey]
}

/** Look at the city as it stands and maybe append one or two letters. Does not touch money, mood, growth or rng. */
export function maybeWriteLetters(city: City, s: SimState, analysis: Analysis): Letter[] {
 if (!s.mailBorn) primeMailbox(city, s)
 const names = cityNames(city, s.streets)
 const room = LETTERS_PER_MONTH - monthCount(s, s.day)
 if (room <= 0) return []
 const added: Letter[] = []
 for (const d of draftsFor(city, s, analysis, names)) {
  if (added.length >= room) break
  const letter = writeDraft(city, s, names, d)
  if (!letter) continue
  accept(s, letter, d.subject)
  added.push(letter)
 }
 return added
}

export function queueLetter(city: City, s: SimState, trigger: LetterTrigger): { ok: boolean; msg: string; letter?: Letter } {
 if (!LETTER_COPY[trigger]) return { ok: false, msg: '没有这种来信。' }
 const names = cityNames(city, s.streets)
 const a = { supply: new Float32Array(city.size * city.size).fill(1), food: { stats: s.food } } as Analysis
 // Reuse the real draft list when the trigger is actually pending; otherwise build a forced one from the current city.
 let d = draftsFor(city, s, a, names).find(x => x.trigger === trigger)
 if (!d) {
  const b = pickResident(city, names, nameSeed(city), s.day + trigger.length)
  if (!b) return { ok: false, msg: '城里还没有可以署名的住户。' }
  const shop = [...city.buildings.values()].find(x => hasShop(x.kind))
  d = { trigger, subject: `force:${trigger}:${s.day}`, x: b.x, y: b.y, shop: trigger === 'shop' ? (shop && names.shops.get(shop.id)) || '森之面包房' : undefined, writerHint: b.id }
 }
 const letter = writeDraft(city, s, names, d)
 if (!letter) return { ok: false, msg: '城里还没有可以署名的住户。' }
 accept(s, letter, d.subject)
 return { ok: true, msg: `收到一封来自${letter.from}的信。`, letter }
}

export function readLetter(s: SimState, id: string) {
 const i = s.letters.findIndex(l => l.id === id)
 if (i < 0) return false
 if (!s.letters[i].read) s.letters = s.letters.map((l, k) => k === i ? { ...l, read: true } : l)
 return true
}

export const unreadLetters = (s: SimState) => s.letters.filter(l => !l.read).length
export const isLetterTrigger = (v: string): v is LetterTrigger => v in LETTER_COPY

/** A thank-you note for a wish that came true (#82), signed by the resident nearest (x, y). Presentation only. */
export function thankLetter(city: City, s: SimState, x: number, y: number, body: string, key: string): Letter | null {
 const names = cityNames(city, s.streets), b = nearestResident(city, names, x, y)
 const addr = b && names.addr.get(b.id)
 if (!b || !addr) return null
 const letter: Letter = { id: `${s.day}:wish:${key}`, trigger: 'wish', day: s.day, at: b.y * city.size + b.x, building: b.id, from: signLine(addr, surnameOf(nameSeed(city), b.id)), body, read: false }
 s.letters = [...s.letters.filter(l => l.id !== letter.id), letter].slice(-MAILBOX_CAP)
 return letter
}
