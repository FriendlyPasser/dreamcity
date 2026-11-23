// Growth album dialog (#83 part 2), opened from 我的城市: the city's milestone pictures in order, a 现在 picture for the
// city being played, and 导出拼图 to save them as one sheet. Reads only; pictures are taken by main.ts at each milestone.
import { zh, shown as named } from './i18n';
import { cityShown } from './goals';
import { collageFileName, collageLayout, photoCaption, THUMB, type AlbumPhoto } from './album'

export type AlbumHooks = {
 load: (id: string) => Promise<AlbumPhoto[]>
 /** The current city as the album camera sees it right now (not stored), with its caption facts. */
 now: () => { image: string; day: number; pop: number } | null
 status: (msg: string) => void
 fail: (msg: string) => void
}
type Shown = { title: string; line: string; image: string; now?: boolean }
const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!
let hooks: AlbumHooks | null = null, shown: Shown[] = [], cityName = ''
export const albumDialog = () => $<HTMLDialogElement>('#album-dialog')
export const albumState = () => ({ open: albumDialog().open, city: cityName, photos: shown.map(s => ({ title: s.title, line: s.line, now: !!s.now, bytes: s.image.length })) })

export function wireAlbum(h: AlbumHooks) {
 hooks = h
 document.querySelector('#app')!.insertAdjacentHTML('beforeend', zh(`<dialog id="album-dialog" class="album-dialog" aria-labelledby="album-title">
  <button type="button" class="icon-btn close" id="album-close" aria-label="关闭">✕</button>
  <h2 id="album-title">成长相册</h2><p class="note" id="album-note" title="每到一个里程碑，都会在城市中心用同一个机位拍一张。"></p>
  <ol class="album-list" id="album-list"></ol>
  <div class="album-acts"><button type="button" id="album-export" class="btn primary">⎙ 导出拼图</button><button type="button" id="album-done" class="btn">合上相册</button></div>
 </dialog>`))
 $('#album-close').onclick = $('#album-done').onclick = () => albumDialog().close()
 $('#album-export').onclick = () => void exportCollage()
}

export async function openAlbum(city: { id: string; name: string }, current: boolean) {
 city = { ...city, name: cityShown(city.name) }
 if (!hooks) return
 let list: AlbumPhoto[] = []
 try { list = await hooks.load(city.id) } catch { hooks.fail(zh`读不出「${city.name}」的相册。`) }
 cityName = city.name
 shown = list.map(p => ({ ...photoCaption(p), image: p.image }))
 const now = current ? hooks.now() : null
 if (now) shown.push({ title: zh('现在'), line: photoCaption({ name: '', ...now }).line, image: now.image, now: true })
 $('#album-title').textContent = zh`${city.name} · 成长相册`
 const ol = $('#album-list')
 ol.replaceChildren(...shown.map(s => {
  const li = document.createElement('li'), img = document.createElement('img'), cap = document.createElement('div'), b = document.createElement('b'), small = document.createElement('small')
  if (s.now) li.className = 'now'
  img.src = s.image; img.alt = zh`${s.title}时的${city.name}`; img.width = THUMB.w; img.height = THUMB.h
  b.textContent = s.title; small.textContent = s.line; cap.append(b, small); li.append(img, cap); return li
 }))
 $('#album-note').textContent = list.length ? zh`⎙ ${list.length} 张 · ${list[0].name} → 现在` : current ? zh('还没有里程碑照片 · 现在') : zh('还没有照片')
 $<HTMLButtonElement>('#album-export').disabled = !shown.length
 if (!albumDialog().open) albumDialog().showModal()
}

const load = (src: string) => new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = src })
async function exportCollage() {
 if (!hooks || !shown.length) return
 try {
  const L = collageLayout(shown.length), cv = document.createElement('canvas'); cv.width = L.width; cv.height = L.height
  const g = cv.getContext('2d')!, serif = '"Source Han Serif SC","Noto Serif SC","Songti SC",serif', sans = '"PingFang SC","Noto Sans SC","Microsoft YaHei",sans-serif'
  g.fillStyle = '#fbf3e1'; g.fillRect(0, 0, L.width, L.height)
  g.fillStyle = '#5e524b'; g.font = `500 30px ${serif}`; g.textBaseline = 'alphabetic'; g.fillText(zh`${named(cityName)} · 成长相册`, L.pad, L.head)
  const imgs = await Promise.all(shown.map(s => load(s.image)))
  shown.forEach((s, i) => {
   const { x, y } = L.at(i)
   g.drawImage(imgs[i], x, y, L.cell.w, L.cell.h)
   g.strokeStyle = '#76625f55'; g.lineWidth = 1; g.strokeRect(x-.5, y-.5, L.cell.w+1, L.cell.h+1)
   g.fillStyle = '#5e524b'; g.font = `500 17px ${serif}`; g.fillText(s.title, x, y+L.cell.h+22)
   g.fillStyle = '#8a7d72'; g.font = `12px ${sans}`; g.fillText(s.line, x, y+L.cell.h+40)
  })
  const a = document.createElement('a'), file = collageFileName(named(cityName))
  a.download = file; a.href = cv.toDataURL('image/png'); a.click()
  hooks.status(zh`成长相册拼图已存到本机：${file}（${L.width}×${L.height}）。`)
 } catch { hooks.fail(zh('拼图没存成：浏览器限制了画布导出。')) }
}
