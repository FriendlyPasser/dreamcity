// Growth album (#83 part 2): one small picture per milestone, from a fixed camera (city centre, fixed zoom, that day's season
// and light). Pure rules here: no DOM, no PixiJS. Pictures live in IndexedDB beside the city (save.ts), never in the save
// itself; a city file can carry them only when the player ticks 导出时带上相册.
import { zh, LOCALE } from './i18n';
import { dateLabel, type Season } from './seasons';

export type AlbumPhoto = { level: number; name: string; day: number; pop: number; season: Season; image: string };
// Storage cap: at most ALBUM_MAX pictures per city, each a JPEG data URL of at most PHOTO_MAX_BYTES (about 20–40 KB is usual
// at THUMB size), so one city's album stays under ALBUM_MAX × PHOTO_MAX_BYTES = 768 KB.
export const ALBUM_MAX = 12, PHOTO_MAX_BYTES = 64*1024;
export const THUMB = { w: 360, h: 225 };
// The fixed camera: zoom and the on-screen frame (CSS px, centred) that is scaled down to THUMB.
export const ALBUM_ZOOM = .5, ALBUM_FRAME = { w: 960, h: 600 };
const SEASONS = new Set(['spring', 'summer', 'autumn', 'winter']);

/** Bytes a data URL decodes to. */
export const dataBytes = (url: string) => Math.floor((url.length-url.indexOf(',')-1)*3/4);

/** One picture per milestone: a repeat of a level replaces nothing (the first time counts). Past the cap, the first picture
 *  (where the city began) stays and the oldest of the rest gives way. Kept in level order. */
export function addPhoto(list: AlbumPhoto[], p: AlbumPhoto): AlbumPhoto[] {
 if (list.some(x => x.level === p.level)) return list;
 const next = [...list, p].sort((a, b) => a.level-b.level || a.day-b.day);
 while (next.length > ALBUM_MAX) next.splice(1, 1);
 return next;
}

/** Album entries from a file or the database: anything malformed or over the size cap is dropped, never fatal. */
export function checkAlbum(raw: unknown): AlbumPhoto[] {
 if (!Array.isArray(raw)) return [];
 const ok: AlbumPhoto[] = [];
 for (const p of raw as Record<string, unknown>[]) {
  if (!p || typeof p !== 'object') continue;
  const { level, name, day, pop, season, image } = p;
  if (!Number.isInteger(level) || (level as number) < 0 || (level as number) > 99) continue;
  if (typeof name !== 'string' || name.length > 12 || !Number.isInteger(day) || (day as number) < 0 || !Number.isInteger(pop) || (pop as number) < 0) continue;
  if (!SEASONS.has(season as string) || typeof image !== 'string' || !/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image) || dataBytes(image) > PHOTO_MAX_BYTES) continue;
  ok.splice(0, ok.length, ...addPhoto(ok, { level: level as number, name, day: day as number, pop: pop as number, season: season as Season, image }));
 }
 return ok;
}

export const photoCaption = (p: { name: string; day: number; pop: number }) => ({ title: p.name, line: zh`${dateLabel(p.day)} · 居民 ${p.pop.toLocaleString(LOCALE)} 人` });

export type CollageLayout = { width: number; height: number; cols: number; pad: number; head: number; cell: { w: number; h: number; cap: number }; at: (i: number) => { x: number; y: number } };
/** A cream sheet: a title line, then the pictures in rows of up to four, each with its milestone and date underneath. */
export function collageLayout(n: number, size = THUMB, maxCols = 4): CollageLayout {
 const cols = Math.max(1, Math.min(maxCols, n)), rows = Math.max(1, Math.ceil(n/cols)), pad = 28, head = 64, cap = 46;
 const cell = { ...size, cap };
 return { width: pad+cols*(cell.w+pad), height: head+pad+rows*(cell.h+cap+pad), cols, pad, head, cell,
  at: i => ({ x: pad+(i%cols)*(cell.w+pad), y: head+pad+Math.floor(i/cols)*(cell.h+cap+pad) }) };
}
export function collageFileName(cityName: string, replay = false) {
 const name = cityName.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/[. ]+$/, '') || zh('梦城');
 return replay ? zh`${name}-成长对比.png` : zh`${name}-成长相册.png`;
}
