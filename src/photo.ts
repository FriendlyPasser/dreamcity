// Photo mode and postcards (#83 part 1). Pure layout and naming: no DOM, no PixiJS, no simulation.
// Everything picked here is a look only (time of day, season, weather, frame); the city and its save never change.
import { zh, LOCALE } from './i18n';
import { dateLabel, type Season, type Weather } from './seasons';

export type Aspect = { id: string; w: number; h: number; label: string };
export const ASPECTS: Aspect[] = [
 { id: '16:9', w: 16, h: 9, label: '16:9' },
 { id: '4:3', w: 4, h: 3, label: '4:3' },
 { id: '1:1', w: 1, h: 1, label: '1:1' },
 { id: '9:16', w: 9, h: 16, label: zh('9:16 竖') },
];
// Times of day as a fraction of the visual day (0 = midnight); null keeps the clock as it is.
export const TIMES: { id: string; t: number | null; label: string }[] = [
 { id: 'now', t: null, label: zh('此刻') }, { id: 'dawn', t: .25, label: zh('清晨') }, { id: 'noon', t: .5, label: zh('正午') },
 { id: 'dusk', t: .77, label: zh('黄昏') }, { id: 'night', t: .03, label: zh('夜晚') },
];
export const SEASONS: { id: Season | 'now'; label: string }[] = [
 { id: 'now', label: zh('当季') }, { id: 'spring', label: zh('春') }, { id: 'summer', label: zh('夏') }, { id: 'autumn', label: zh('秋') }, { id: 'winter', label: zh('冬') },
];
export const WEATHERS: { id: Weather | 'now'; label: string }[] = [
 { id: 'now', label: zh('当天') }, { id: 'clear', label: zh('晴') }, { id: 'cloudy', label: zh('多云') }, { id: 'rain', label: zh('小雨') }, { id: 'snow', label: zh('小雪') },
];
export const NOTE_MAX = 30;
// Postcards are exported at twice the on-screen size.
export const POSTCARD_SCALE = 2;

export type Rect = { x: number; y: number; w: number; h: number };
/** The largest frame of this aspect that fits the view minus the photo panel (bottom) and a margin, centred in what is left. */
export function frameRect(view: { w: number; h: number }, aspect: Aspect, panel = 0, margin = 16): Rect {
 const aw = Math.max(1, view.w-margin*2), ah = Math.max(1, view.h-panel-margin*2);
 let w = aw, h = w*aspect.h/aspect.w;
 if (h > ah) { h = ah; w = h*aspect.w/aspect.h; }
 w = Math.floor(w); h = Math.floor(h);
 return { x: Math.round(margin+(aw-w)/2), y: Math.round(margin+(ah-h)/2), w, h };
}

export type PostcardLayout = { width: number; height: number; border: number; photo: Rect; title: number; sub: number; note: number; titleY: number; districtY: number; noteY: number };
/** A cream card: the photo with an even border, then a caption band (city name, date and residents, an optional line). */
export function postcardLayout(photoW: number, photoH: number, hasNote: boolean, s = POSTCARD_SCALE, hasDistrict = false): PostcardLayout {
 const title = Math.round(Math.max(18*s, Math.min(30*s, photoW*.034))), sub = Math.round(title*.52), note = Math.round(title*.6);
 const border = Math.round(title*.9);
 const titleY = border+photoH+Math.round(title*1.45);
 const districtY = titleY+(hasDistrict ? Math.round(sub*1.55) : 0), noteY = districtY+Math.round(note*1.9);
 const height = (hasNote ? noteY : districtY)+Math.round(border*.95);
 return { width: photoW+border*2, height, border, photo: { x: border, y: border, w: photoW, h: photoH }, title, sub, note, titleY, districtY, noteY };
}

export type Caption = { title: string; date: string; pop: string; note: string; district: string };
export function postcardCaption(cityName: string, day: number, pop: number, note: string, district = ''): Caption {
 return { title: cityName, date: dateLabel(day), pop: zh`居民 ${pop.toLocaleString(LOCALE)} 人`, note: cleanNote(note), district };
}
/** One line, at most NOTE_MAX characters (counted by code point, so emoji are not split). */
export function cleanNote(raw: string) { return [...raw.replace(/\s+/g, ' ').trim()].slice(0, NOTE_MAX).join(''); }

/** `城市名-明信片-建城第1年·9月1日.png`: characters no file system accepts become `_`. */
export function postcardFileName(cityName: string, day: number) {
 const safe = cityName.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').replace(/[. ]+$/, '') || zh('梦城');
 return zh`${safe}-明信片-${dateLabel(day).replace(/\s+/g, '')}.png`;
}
