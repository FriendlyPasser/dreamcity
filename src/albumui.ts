// Growth album dialog (#83 part 2), opened from 我的城市: the city's milestone pictures in order, a 现在 picture for the
// city being played, and 导出拼图 to save them as one sheet.
import { Rectangle, type Application, type Container } from 'pixi.js';
import { zh, shown as named } from './i18n';
import { cityShown } from './goals';
import type { Camera } from './camera';
import { ALBUM_FRAME, ALBUM_ZOOM, PHOTO_MAX_BYTES, collageFileName, collageLayout, dataBytes, photoCaption, THUMB, type AlbumPhoto } from './album'
import { dateLabel } from './seasons';
import { TIMELAPSE_SIZE, type TimelapseFrame } from './timelapse';

type AlbumScene = { app: Application; center: { x: number; y: number }; camera: Camera; hidden: Container[]; background: string };
type CaptureHooks = { setCamera: (c: Camera) => void; render: () => void; settle: () => void };

export function renderAlbumImage({ app, center, camera, hidden, background }: AlbumScene, { setCamera, render, settle }: CaptureHooks, annual: boolean) {
 const visible=hidden.map(layer=>layer.visible);
 try{
  setCamera({x:innerWidth/2-center.x*ALBUM_ZOOM,y:innerHeight/2-center.y*ALBUM_ZOOM,zoom:ALBUM_ZOOM});
  hidden.forEach(layer=>{layer.visible=false;});
  render();settle();
  const { w, h } = annual ? TIMELAPSE_SIZE : THUMB;
  const fw=annual?ALBUM_FRAME.w:Math.min(ALBUM_FRAME.w,innerWidth),fh=Math.round(fw*h/w),frame=new Rectangle(Math.round((innerWidth-fw)/2),Math.round((innerHeight-fh)/2),fw,fh);
  const src=app.renderer.extract.canvas({target:app.stage,frame,resolution:w/fw}) as HTMLCanvasElement;
  const cv=document.createElement('canvas');cv.width=w;cv.height=h;const g=cv.getContext('2d')!;
  g.fillStyle=background;g.fillRect(0,0,w,h);g.drawImage(src,0,0,w,h);
  return cv;
 }catch{return null;}
 finally{setCamera(camera);hidden.forEach((layer,i)=>{layer.visible=visible[i];});render();}
}

export function encodeAlbumImage(cv: HTMLCanvasElement | null) {
 if (!cv) return null;
 try {
  let q=.82,image=cv.toDataURL('image/jpeg',q);while(dataBytes(image)>PHOTO_MAX_BYTES&&q>.3){q-=.15;image=cv.toDataURL('image/jpeg',q);}
  return dataBytes(image)<=PHOTO_MAX_BYTES?image:null;
 } catch { return null; }
}

export type AlbumHooks = {
 load: (id: string) => Promise<AlbumPhoto[]>
 loadTimelapse: (id: string) => Promise<TimelapseFrame[]>
 /** The current city as the album camera sees it right now (not stored), with its caption facts. */
 now: () => { image: string; day: number; pop: number } | null
 status: (msg: string) => void
 fail: (msg: string) => void
}
type Shown = { title: string; line: string; image: string; now?: boolean }
const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!
let hooks: AlbumHooks | null = null, shown: Shown[] = [], cityName = ''
let frames: TimelapseFrame[] = [], urls: string[] = [], index = 0, timer: ReturnType<typeof setInterval> | undefined, request = 0;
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
 const toggle = document.createElement('button');
 toggle.type = 'button'; toggle.id = 'album-timelapse'; toggle.className = 'btn';
 toggle.setAttribute('aria-controls', 'timelapse');
 $('#album-export').before(toggle);
 $('#album-list').after(document.createRange().createContextualFragment(`<section id="timelapse" hidden>
  <p class="note" id="timelapse-empty"></p>
  <figure id="timelapse-frame"><img width="480" height="300" alt=""><figcaption id="timelapse-caption"></figcaption></figure>
  <div class="timelapse-controls" id="timelapse-controls">
   <button type="button" id="timelapse-play" class="btn"></button>
   <input type="range" id="timelapse-seek" min="0" aria-label="${zh('回放进度')}">
   <select id="timelapse-speed" aria-label="${zh('回放速度')}">${Array.from({length: 7}, (_, i) => i+2).map(n => `<option value="${n}"${n === 4 ? ' selected' : ''}>${zh`${n} 帧/秒`}</option>`).join('')}</select>
  </div>
 </section>`));
 const close = () => albumDialog().close();
 $('#album-close').onclick = $('#album-done').onclick = close;
 albumDialog().addEventListener('close', () => { stopReplay(); releaseFrames(); });
 toggle.onclick = () => showReplay($('#timelapse').hidden);
 $('#album-export').onclick = () => void exportCollage(!$('#timelapse').hidden);
 $('#timelapse-play').onclick = () => timer === undefined ? startReplay() : stopReplay();
 $<HTMLInputElement>('#timelapse-seek').oninput = e => { stopReplay(); showFrame(+(e.currentTarget as HTMLInputElement).value); };
 $<HTMLSelectElement>('#timelapse-speed').onchange = () => { if (timer !== undefined) startReplay(); };
}

export async function openAlbum(city: { id: string; name: string }, current: boolean) {
 city = { ...city, name: cityShown(city.name) }
 if (!hooks) return
 const open = ++request;
 const [list, timeline] = await Promise.all([
  hooks.load(city.id).catch(() => { hooks?.fail(zh`读不出「${city.name}」的相册。`); return []; }),
  hooks.loadTimelapse(city.id).catch(() => null)
 ]);
 if (open !== request) return;
 stopReplay(); releaseFrames();
 frames = timeline ?? [];
 $('#timelapse-empty').textContent = timeline ? zh('还没有年度照片，每年 3 月 1 日会自动拍一张。') : zh('暂时读不出年度照片。');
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
 showReplay(false);
 if (!albumDialog().open) albumDialog().showModal()
}

function releaseFrames() {
 $('#timelapse-frame img').removeAttribute('src');
 for (const url of urls) URL.revokeObjectURL(url);
 urls = []; frames = [];
}
function showReplay(on: boolean) {
 stopReplay();
 const toggle = $('#album-timelapse');
 toggle.textContent = on ? zh('里程碑照片') : zh('▶ 延时回放');
 toggle.setAttribute('aria-expanded', String(on));
 $('#album-note').hidden = $('#album-list').hidden = on;
 $('#timelapse').hidden = !on;
 const exp = $<HTMLButtonElement>('#album-export');
 exp.textContent = on ? zh('⎙ 导出成长对比长图') : zh('⎙ 导出拼图');
 exp.disabled = on ? !frames.length : !shown.length;
 if (!on) return;
 if (!urls.length) urls = frames.map(f => URL.createObjectURL(f.image));
 $('#timelapse-empty').hidden = !!frames.length;
 $('#timelapse-frame').hidden = $('#timelapse-controls').hidden = !frames.length;
 $<HTMLButtonElement>('#timelapse-play').disabled = $<HTMLInputElement>('#timelapse-seek').disabled = frames.length < 2;
 $<HTMLInputElement>('#timelapse-seek').max = String(frames.length-1);
 if (frames.length) showFrame(0);
}
function showFrame(i: number) {
 index = i;
 const title = dateLabel(frames[i].day), img = $<HTMLImageElement>('#timelapse-frame img');
 img.src = urls[i]; img.alt = zh`${title}的城市`;
 $('#timelapse-caption').textContent = `${title} · ${i+1} / ${frames.length}`;
 $<HTMLInputElement>('#timelapse-seek').value = String(i);
}
function stopReplay() {
 clearInterval(timer); timer = undefined;
 $('#timelapse-play').textContent = zh('▶ 播放');
}
function startReplay() {
 stopReplay();
 if (frames.length < 2) return;
 const fps = +$<HTMLSelectElement>('#timelapse-speed').value;
 $('#timelapse-play').textContent = zh('Ⅱ 暂停');
 timer = setInterval(() => showFrame((index+1)%frames.length), 1000/fps);
}

const load = (src: string) => new Promise<HTMLImageElement>((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = src })
async function exportCollage(replay: boolean) {
 if (!hooks) return;
 const pics = replay ? frames.map((f, i) => ({ title: dateLabel(f.day), line: '', image: urls[i] })) : shown;
 if (!pics.length) return;
 const name = named(cityName), title = replay ? zh`${name} · 成长对比` : zh`${name} · 成长相册`;
 try {
  const L = replay ? collageLayout(pics.length, TIMELAPSE_SIZE, 2) : collageLayout(pics.length), cv = document.createElement('canvas'); cv.width = L.width; cv.height = L.height
  const g = cv.getContext('2d')!, serif = '"Source Han Serif SC","Noto Serif SC","Songti SC",serif', sans = '"PingFang SC","Noto Sans SC","Microsoft YaHei",sans-serif'
  g.fillStyle = '#fbf3e1'; g.fillRect(0, 0, L.width, L.height)
  g.fillStyle = '#5e524b'; g.font = `500 30px ${serif}`; g.textBaseline = 'alphabetic'; g.fillText(title, L.pad, L.head)
  const imgs = await Promise.all(pics.map(s => load(s.image)))
  pics.forEach((s, i) => {
   const { x, y } = L.at(i)
   g.drawImage(imgs[i], x, y, L.cell.w, L.cell.h)
   g.strokeStyle = '#76625f55'; g.lineWidth = 1; g.strokeRect(x-.5, y-.5, L.cell.w+1, L.cell.h+1)
   g.fillStyle = '#5e524b'; g.font = `500 17px ${serif}`; g.fillText(s.title, x, y+L.cell.h+22)
   g.fillStyle = '#8a7d72'; g.font = `12px ${sans}`; g.fillText(s.line, x, y+L.cell.h+40)
  })
  const a = document.createElement('a'), file = collageFileName(name, replay)
  const blob = await new Promise<Blob | null>(resolve => cv.toBlob(resolve));
  if (!blob) throw new Error('Canvas export failed');
  const url = URL.createObjectURL(blob);
  a.download = file; a.href = url; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  hooks.status(replay ? zh`成长对比长图已存到本机：${file}（${L.width}×${L.height}）。` : zh`成长相册拼图已存到本机：${file}（${L.width}×${L.height}）。`)
 } catch { hooks.fail(zh('拼图没存成：浏览器限制了画布导出。')) }
}
