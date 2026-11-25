import { CAL_START } from './seasons';

export type TimelapseFrame = { day: number; image: Blob };
export const TIMELAPSE_SIZE = { w: 480, h: 300 };
export const TIMELAPSE_MAX = 60, TIMELAPSE_MAX_BYTES = 1_500_000;
const MONTH = 30, YEAR = 12*MONTH, MARCH_1 = (YEAR+2*MONTH-CAL_START)%YEAR;
const WEBP = 'image/webp', JPEG = 'image/jpeg', FRAME_QUALITY = .82;
const cityYear = (day: number) => Math.floor(day/YEAR);

export function encodeTimelapseFrame(canvas: Pick<HTMLCanvasElement, 'toBlob'>, ready: (image: Blob) => void) {
 canvas.toBlob(image => {
  if (image?.type === WEBP) ready(image);
  else canvas.toBlob(fallback => { if (fallback?.type === JPEG) ready(fallback); }, JPEG, FRAME_QUALITY);
 }, WEBP, FRAME_QUALITY);
}

export class TimelapseClock {
 private generation = -1;
 private due: number | null = null;
 private capturedYear = -1;

 observe(generation: number, day: number, advanced: boolean, ready: boolean): number | null {
  if (generation !== this.generation) { this.generation = generation; this.due = null; this.capturedYear = -1; }
  const year = cityYear(day);
  if (this.due !== null && (day < this.due || cityYear(this.due) !== year)) this.due = null;
  if (advanced && this.due === null && year > this.capturedYear && day%YEAR >= MARCH_1) this.due = day;
  if (!ready || this.due === null) return null;
  this.due = null;
  this.capturedYear = year;
  return day;
 }
}

export function checkTimelapse(raw: unknown): TimelapseFrame[] {
 if (!Array.isArray(raw)) return [];
 const years = new Map<number, TimelapseFrame>();
 for (const p of raw as TimelapseFrame[]) {
  if (!Number.isSafeInteger(p?.day) || p.day < 0 || !(p.image instanceof Blob) ||
      (p.image.type !== WEBP && p.image.type !== JPEG) || !p.image.size || p.image.size > TIMELAPSE_MAX_BYTES) continue;
  const year = cityYear(p.day);
  if (!years.has(year)) years.set(year, p);
 }
 const frames = [...years.values()].sort((a,b) => a.day-b.day).slice(-TIMELAPSE_MAX);
 let bytes = frames.reduce((n, f) => n+f.image.size, 0);
 while (bytes > TIMELAPSE_MAX_BYTES) bytes -= frames.shift()!.image.size;
 return frames;
}
