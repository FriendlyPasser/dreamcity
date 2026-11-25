// Photo mode (#83 part 1): the 拍照 button hides the game, pauses the city and opens a small 写真馆 panel. Time of day, season,
// weather and frame are a look only; leaving puts everything back. 存成明信片 saves a cream-bordered postcard (twice the
// on-screen size) to this computer. Nothing is uploaded, and the city and its save are never touched.
import { zh, quote } from './i18n';
import type { Season, Weather } from './seasons'
import { ASPECTS, NOTE_MAX, POSTCARD_SCALE, SEASONS, TIMES, WEATHERS, frameRect, postcardCaption, postcardFileName, postcardLayout, type Rect } from './photo'

export type Pose = { time: number | null; season: Season | null; weather: Weather | null }
export type PhotoHooks = {
 enter: () => void
 exit: () => void
 pose: (p: Pose) => void
 /** The stage inside `frame` (CSS pixels) at `scale`, and the two scene background colours behind it. */
 capture: (frame: Rect, scale: number) => Promise<{ image: HTMLCanvasElement; bg: [number, number] }>
 caption: (frame: Rect) => { name: string; day: number; pop: number; district: string }
 status: (msg: string) => void
 fail: (msg: string) => void
}

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!
const hex = (n: number) => '#'+n.toString(16).padStart(6, '0')
let hooks: PhotoHooks | null = null
const state = { on: false, time: 'now', season: 'now', weather: 'now', aspect: '16:9', frame: { x: 0, y: 0, w: 0, h: 0 } as Rect, saved: null as null | { file: string; w: number; h: number } }
export const photoState = () => ({ ...state, frame: { ...state.frame } })
export const photoOn = () => state.on

const seg = (key: string, items: { id: string; label: string }[], label: string) =>
 `<div class="photo-row"><span class="photo-k">${label}</span><div class="seg" role="group" aria-label="${label}">${items.map(i => `<button type="button" data-photo-${key}="${i.id}" aria-pressed="false">${i.label}</button>`).join('')}</div></div>`

export const rotationButtons = () => `<button type="button" data-turn="left" class="chip round" title="${zh('向左旋转 · Q')}" aria-label="${zh('向左旋转 · Q')}">↶</button><button type="button" data-turn="right" class="chip round" title="${zh('向右旋转 · E')}" aria-label="${zh('向右旋转 · E')}">↷</button>`;

export function wirePhoto(h: PhotoHooks) {
 hooks = h
 const root = document.querySelector<HTMLElement>('#app')!
 root.insertAdjacentHTML('beforeend', `<div id="photo-frame" class="photo-frame" hidden aria-hidden="true"></div>
 <section id="photo" class="photo-panel" hidden aria-label="${zh`拍照模式`}">
  <div class="photo-head"><b>${zh`写真馆`}</b><small>${zh`拖动画面取景，滚轮缩放。城市暂停，退出后一切照旧。`}</small></div>
  ${seg('time', TIMES, zh('时刻'))}${seg('season', SEASONS, zh('季节'))}${seg('weather', WEATHERS, zh('天气'))}${seg('aspect', ASPECTS, zh('画幅'))}
  <div class="photo-row"><input id="photo-note" type="text" maxlength="${NOTE_MAX}" placeholder="${zh`写一句话（可不写）`}" autocomplete="off" aria-label="${zh`明信片上的一句话`}"></div>
  <div class="photo-row photo-acts">${rotationButtons()}<button type="button" id="photo-save" class="btn primary">${zh`⎙ 存成明信片`}</button><button type="button" id="photo-exit" class="btn">${zh`退出 · Esc`}</button></div>
 </section>`)
 for (const k of ['time', 'season', 'weather', 'aspect'] as const)
  document.querySelectorAll<HTMLButtonElement>(`[data-photo-${k}]`).forEach(b => b.onclick = () => { state[k] = b.getAttribute(`data-photo-${k}`)!; sync(); if (k !== 'aspect') applyPose() })
 $('#photo-save').onclick = () => void savePostcard()
 $('#photo-exit').onclick = () => exitPhoto()
 // Only camera controls (arrows / WASD / Q / E) reaches the game while the photo panel is open: no pause, tools, undo or hide-UI. Esc leaves
 // (from the note field it first lets go of the field). Keys on the panel's own buttons keep their default (Space / Enter click).
 window.addEventListener('keydown', e => {
  if (!state.on) return
  const t = e.target as HTMLElement | null, inPanel = !!t?.closest?.('#photo')
  if (t instanceof HTMLInputElement && inPanel) { e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); t.blur() } return }
  if (e.key === 'Escape') { e.stopPropagation(); e.preventDefault(); exitPhoto(); return }
  if (!(t instanceof HTMLInputElement) && /^(arrow(up|down|left|right)|[wasdqe])$/i.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) return
  e.stopPropagation()
 }, true)
 addEventListener('resize', () => { if (state.on) placeFrame() })
}

function sync() {
 for (const k of ['time', 'season', 'weather', 'aspect'] as const)
  document.querySelectorAll<HTMLButtonElement>(`[data-photo-${k}]`).forEach(b => b.setAttribute('aria-pressed', String(b.getAttribute(`data-photo-${k}`) === state[k])))
 placeFrame()
}
function applyPose() {
 hooks!.pose({ time: TIMES.find(t => t.id === state.time)!.t, season: state.season === 'now' ? null : state.season as Season, weather: state.weather === 'now' ? null : state.weather as Weather })
}
function placeFrame() {
 const panel = $('#photo').getBoundingClientRect().height+12
 state.frame = frameRect({ w: innerWidth, h: innerHeight }, ASPECTS.find(a => a.id === state.aspect)!, panel)
 const f = $('#photo-frame'), r = state.frame
 Object.assign(f.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` })
}

export function enterPhoto() {
 if (state.on || !hooks) return
 state.on = true; state.time = state.season = state.weather = 'now'
 hooks.enter()
 document.body.classList.add('photo-mode')
 $('#photo').hidden = false; $('#photo-frame').hidden = false
 sync(); applyPose()
 $<HTMLButtonElement>('#photo-save').focus({ preventScroll: true })
}
export function exitPhoto() {
 if (!state.on || !hooks) return
 state.on = false
 $('#photo').hidden = true; $('#photo-frame').hidden = true
 document.body.classList.remove('photo-mode')
 hooks.exit()
}

async function savePostcard() {
 if (!hooks) return
 const btn = $<HTMLButtonElement>('#photo-save'); btn.disabled = true
 try {
  const s = POSTCARD_SCALE, f = state.frame, { image, bg } = await hooks.capture(f, s)
  const c = hooks.caption(f), cap = postcardCaption(c.name, c.day, c.pop, $<HTMLInputElement>('#photo-note').value, c.district)
  const L = postcardLayout(image.width, image.height, !!cap.note, s, !!cap.district)
  const cv = document.createElement('canvas'); cv.width = L.width; cv.height = L.height
  const g = cv.getContext('2d')!
  g.fillStyle = '#fbf3e1'; g.fillRect(0, 0, L.width, L.height)
  // The scene's soft radial background (CSS on #scene, not in the canvas), as it falls inside the frame.
  const cx = (innerWidth*.52-f.x)*s, cy = (innerHeight*.53-f.y)*s, rx = Math.max(innerWidth*.52, innerWidth*.48)*Math.SQRT2*s, ry = Math.max(innerHeight*.53, innerHeight*.47)*Math.SQRT2*s
  g.save(); g.beginPath(); g.rect(L.photo.x, L.photo.y, L.photo.w, L.photo.h); g.clip()
  g.translate(L.photo.x+cx, L.photo.y+cy); g.scale(1, ry/rx)
  const grad = g.createRadialGradient(0, 0, 0, 0, 0, rx); grad.addColorStop(0, hex(bg[0])); grad.addColorStop(.75, hex(bg[1])); grad.addColorStop(1, hex(bg[1]))
  g.fillStyle = grad; g.fillRect(-1e5, -1e5, 2e5, 2e5)
  g.restore()
  g.drawImage(image, L.photo.x, L.photo.y, L.photo.w, L.photo.h)
  g.strokeStyle = '#76625f55'; g.lineWidth = s; g.strokeRect(L.photo.x-s/2, L.photo.y-s/2, L.photo.w+s, L.photo.h+s)
  const serif = '"Source Han Serif SC","Noto Serif SC","Songti SC","Hiragino Mincho ProN",serif', sans = '"PingFang SC","Hiragino Sans GB","Noto Sans SC","Microsoft YaHei",sans-serif'
  const right = L.width-L.border, left = L.border
  g.textBaseline = 'alphabetic'; g.fillStyle = '#8a7d72'; g.textAlign = 'right'; g.font = `${L.sub}px ${sans}`
  g.fillText(cap.date, right, L.titleY-L.sub*1.25); g.fillText(cap.pop, right, L.titleY)
  const meta = Math.max(g.measureText(cap.date).width, g.measureText(cap.pop).width)
  g.textAlign = 'left'; g.fillStyle = '#5e524b'; g.font = `500 ${L.title}px ${serif}`
  g.fillText(fit(g, cap.title, right-left-meta-L.title), left, L.titleY)
  if (cap.district) { g.fillStyle = '#8a3126'; g.font = `${L.sub}px ${serif}`; g.fillText(fit(g, cap.district, right-left), left, L.districtY) }
  if (cap.note) { g.fillStyle = '#76625f'; g.font = `${L.note}px ${serif}`; g.fillText(fit(g, quote(cap.note), right-left), left, L.noteY) }
  const file = postcardFileName(c.name, c.day), a = document.createElement('a')
  a.download = file; a.href = cv.toDataURL('image/png'); a.click()
  state.saved = { file, w: L.width, h: L.height }
  hooks.status(zh`明信片已存到本机：${file}（${L.width}×${L.height}）。`)
 } catch { hooks.fail(zh('明信片没存成：浏览器限制了画布导出。')) }
 finally { btn.disabled = false }
}
// Shorten with an ellipsis until the text fits.
function fit(g: CanvasRenderingContext2D, t: string, w: number) {
 if (g.measureText(t).width <= w) return t
 const cs = [...t]; while (cs.length > 1 && g.measureText(cs.join('')+'…').width > w) cs.pop()
 return cs.join('')+'…'
}
