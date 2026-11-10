// Resident wishes list (#82). A small popover above the bottom bar, opened from the 心愿 tab beside the milestone.
// Text is written at paint time from the current names (shops, addresses, streets), so a renamed street shows at once.
import type { City } from './core'
import type { SimState } from './sim'
import { describeWish, type Wish } from './wishes'
import { cityNames } from './names'

export type WishHooks = { locate: (w: Wish, title: string) => void; accept: (id: number) => void; decline: (id: number) => void }

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!
const esc = (t: string) => t.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!))
let hooks: WishHooks | null = null, key = ''

export const wishPop = () => $<HTMLElement>('#wish-list')
export const wishOpen = () => !wishPop().hidden

export function wireWishes(h: WishHooks) {
 hooks = h
 $('#wish-btn').onclick = () => toggleWishes()
 document.addEventListener('keydown', e => { if (e.key === 'Escape' && wishOpen()) { e.stopPropagation(); closeWishes() } }, true)
}
let last: { city: City; s: SimState } | null = null
export function toggleWishes(open = !wishOpen()) {
 const pop = wishPop()
 pop.hidden = !open
 if (open) { // Anchored just above the tab, kept on screen at phone widths.
  // Above the whole dock (tool hint strip included), so nothing in the bottom bar is covered.
  const r = $('#wish-btn').getBoundingClientRect(), dock = document.querySelector('.dock')?.getBoundingClientRect(), w = Math.min(320, innerWidth-24)
  pop.style.left = `${Math.max(12, Math.min(r.left-8, innerWidth-w-12))}px`
  pop.style.bottom = `${Math.max(12, innerHeight-Math.min(r.top, dock?.top ?? r.top)+8)}px`
  pop.style.maxHeight = `${Math.max(160, Math.min(440, Math.min(r.top, dock?.top ?? r.top)-80))}px`
 }
 $('#wish-btn').setAttribute('aria-expanded', String(open))
 if (open && last) { key = ''; paintWishes(last.city, last.s) }
}
export const closeWishes = () => toggleWishes(false)

/** Badge every snapshot; the list only while it is open and only when its text changes. */
export function paintWishes(city: City, s: SimState) {
 last = { city, s }
 const fresh = s.wishes.filter(w => !w.accepted).length, btn = $('#wish-btn'), count = $('#wish-count')
 count.textContent = String(s.wishes.length)
 count.hidden = !s.wishes.length
 btn.classList.toggle('fresh', fresh > 0)
 btn.title = s.wishes.length ? `${s.wishes.length} 个居民心愿${fresh ? `，${fresh} 个还没回应` : ''}` : '居民心愿'
 if (!wishOpen()) return
 const names = cityNames(city, s.streets)
 const items = s.wishes.map(w => ({ w, t: describeWish(city, s, w, names) }))
 const html = items.length ? items.map(({ w, t }) => `<li data-wish="${w.id}"${w.accepted ? ' class="taken"' : ''}>
  <button type="button" class="wish-title" data-go="${w.id}" title="看看这个地方">${esc(t.title)}</button>
  <p>${esc(t.body)}</p>
  <small class="wish-hint">${esc(t.hint)}</small>
  <div class="wish-foot"><small>酬谢 ${esc(t.reward)}</small>${w.accepted ? '<span class="wish-on">进行中</span>' : `<span><button type="button" class="btn-text" data-decline="${w.id}">婉拒</button><button type="button" class="wish-accept" data-accept="${w.id}">接下</button></span>`}</div>
 </li>`).join('') : '<li class="wish-empty">现在没有心愿。城里的人，过得还算安稳。</li>'
 if (html === key) return
 key = html
 const list = $('#wish-items')
 list.innerHTML = html
 const find = (id: string) => items.find(i => i.w.id === Number(id))
 list.querySelectorAll<HTMLButtonElement>('[data-go]').forEach(b => b.onclick = () => { const i = find(b.dataset.go!); if (i) { closeWishes(); hooks?.locate(i.w, i.t.title) } })
 list.querySelectorAll<HTMLButtonElement>('[data-accept]').forEach(b => b.onclick = () => hooks?.accept(Number(b.dataset.accept)))
 list.querySelectorAll<HTMLButtonElement>('[data-decline]').forEach(b => b.onclick = () => hooks?.decline(Number(b.dataset.decline)))
}
