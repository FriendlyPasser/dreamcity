import test from 'node:test';
import assert from 'node:assert/strict';
import { checkTimelapse, encodeTimelapseFrame, TimelapseClock, TIMELAPSE_MAX, TIMELAPSE_MAX_BYTES } from '../src/timelapse';

const march = (year: number) => 180 + year*360;
const frame = (year: number, bytes = 8) => ({ day: march(year), image: new Blob([new Uint8Array(bytes)], { type: 'image/webp' }) });

test('timelapse is due on a simulated March 1, and waits for a current snapshot of that city', () => {
 const clock = new TimelapseClock();
 assert.equal(clock.observe(1, 179, true, true), null);
 assert.equal(clock.observe(1, 180, false, true), null, 'loading or editing to March 1 does not take a photo');
 assert.equal(clock.observe(1, 180, true, true), 180);
 assert.equal(clock.observe(1, 181, true, true), null);
 assert.equal(clock.observe(1, 540, true, false), null, 'do not photograph a stale view');
 assert.equal(clock.observe(1, 541, true, true), 541);
 assert.equal(clock.observe(1, 900, true, false), null);
 assert.equal(clock.observe(2, 900, false, true), null, 'do not carry a pending photo across city loads');
});

test('timelapse falls back to JPEG when WebP encoding returns PNG', () => {
 const calls: (string | undefined)[] = [];
 const images: Blob[] = [];
 encodeTimelapseFrame({ toBlob(cb, type) {
  calls.push(type);
  cb(new Blob(['frame'], { type: type === 'image/jpeg' ? type : 'image/png' }));
 } }, image => images.push(image));
 assert.deepEqual(calls, ['image/webp', 'image/jpeg']);
 assert.deepEqual(images.map(image => image.type), ['image/jpeg']);
 const jpeg = { day: march(1), image: images[0] };
 assert.deepEqual(checkTimelapse([frame(0), jpeg]), [frame(0), jpeg]);
});

test('timelapse catches up after a skipped March 1, but never in the next city year', () => {
 const clock = new TimelapseClock();
 assert.equal(clock.observe(1, march(0)-1, true, true), null);
 assert.equal(clock.observe(1, march(0)+3, true, true), march(0)+3);
 assert.equal(clock.observe(1, 359, true, true), null, 'only one photo for the year');
 assert.equal(clock.observe(1, march(1)+50, true, false), null);
 assert.equal(clock.observe(1, 710, false, true), 710, 'a pending photo can be taken later in that year');
 assert.equal(clock.observe(1, march(2)+1, true, false), null);
 assert.equal(clock.observe(1, 1080, true, true), null, 'do not carry a pending photo into the next year');
 assert.equal(clock.observe(1, march(3)+1, true, true), march(3)+1);
});

test('timelapse retains the first WebP for each year and evicts the oldest frames to meet both bounds', () => {
 const oldest = frame(0), first = frame(1), later = { ...frame(1, 9), day: march(1)+1 };
 assert.deepEqual(checkTimelapse([first, oldest, later, null, { ...frame(2), image: new Blob(['png'], { type: 'image/png' }) }]), [oldest, first]);
 const frames = Array.from({ length: TIMELAPSE_MAX+1 }, (_, i) => frame(i));
 assert.deepEqual(checkTimelapse(frames), frames.slice(1));
 const large = Array.from({ length: 4 }, (_, i) => frame(i, TIMELAPSE_MAX_BYTES/2));
 assert.deepEqual(checkTimelapse([frame(4, TIMELAPSE_MAX_BYTES+1), ...large]), large.slice(-2));
});
