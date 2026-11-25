import { CAL_START } from './seasons';

export type TimelapseFrame = { day: number; image: Blob };
export const TIMELAPSE_SIZE = { w: 480, h: 300 };
export const TIMELAPSE_MAX = 60, TIMELAPSE_MAX_BYTES = 1_500_000;
const MONTH = 30, YEAR = 12*MONTH, MARCH_1 = 2*MONTH;
const WEBP = 'image/webp', JPEG = 'image/jpeg', FRAME_QUALITY = .82;

export function encodeTimelapseFrame(canvas: Pick<HTMLCanvasElement, 'toBlob'>, ready: (image: Blob) => void) {
 canvas.toBlob(image => {
  if (image?.type === WEBP) ready(image);
  else canvas.toBlob(fallback => { if (fallback?.type === JPEG) ready(fallback); }, JPEG, FRAME_QUALITY);
 }, WEBP, FRAME_QUALITY);
}

export class TimelapseClock {
 private generation = -1;
 private due: number | null = null;

 observe(generation: number, day: number, advanced: boolean, ready: boolean): number | null {
  if (generation !== this.generation) { this.generation = generation; this.due = null; }
  if (advanced && (day+CAL_START)%YEAR === MARCH_1) this.due = day;
  if (this.due !== null && (day < this.due || day >= this.due+MONTH)) this.due = null;
  if (!ready || this.due === null) return null;
  this.due = null;
  return day;
 }
}

export function checkTimelapse(raw: unknown): TimelapseFrame[] {
 if (!Array.isArray(raw)) return [];
 const years = new Map<number, TimelapseFrame>();
 for (const p of raw as TimelapseFrame[]) {
  if (!Number.isSafeInteger(p?.day) || p.day < 0 || !(p.image instanceof Blob) ||
      (p.image.type !== WEBP && p.image.type !== JPEG) || !p.image.size || p.image.size > TIMELAPSE_MAX_BYTES) continue;
  const year = Math.floor((p.day+CAL_START-MARCH_1)/YEAR);
  if (!years.has(year)) years.set(year, p);
 }
 const frames = [...years.values()].sort((a,b) => a.day-b.day).slice(-TIMELAPSE_MAX);
 let bytes = frames.reduce((n, f) => n+f.image.size, 0);
 while (bytes > TIMELAPSE_MAX_BYTES) bytes -= frames.shift()!.image.size;
 return frames;
}
