// Paper grain over the whole picture (#274): fine tooth plus a few soft watercolour blooms in a faint warm brown, laid over with
// plain alpha so it only darkens a touch. (Multiply would turn the canvas black wherever nothing is drawn underneath, such as
// open country, where the page background shows through.) It sits on the stage, so album shots and the timelapse keep it too. Picture only.
import { Texture, TilingSprite } from 'pixi.js';
import { seeded } from './core';
import type { Camera } from './camera';

export const PAPER_SIZE = 256;

// Value noise on a wrapped grid so the tile repeats without a seam.
function wrappedNoise(size: number, cells: number, rand: () => number) {
 const grid = Array.from({ length: cells*cells }, rand), at = (x: number, y: number) => grid[((y+cells)%cells)*cells+(x+cells)%cells];
 const out = new Float32Array(size*size), step = size/cells, ease = (t: number) => t*t*(3-2*t);
 for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
  const gx = x/step, gy = y/step, ix = Math.floor(gx), iy = Math.floor(gy), tx = ease(gx-ix), ty = ease(gy-iy);
  const top = at(ix, iy)*(1-tx)+at(ix+1, iy)*tx, bottom = at(ix, iy+1)*(1-tx)+at(ix+1, iy+1)*tx;
  out[y*size+x] = top*(1-ty)+bottom*ty;
 }
 return out;
}

// RGBA pixels of one tile: a warm brown at no more than about an eighth opacity, so colours shift by a few levels at most.
export function paperPixels(size = PAPER_SIZE) {
 const rand = seeded(274), blooms = wrappedNoise(size, 4, rand), fibres = wrappedNoise(size, 32, rand), px = new Uint8ClampedArray(size*size*4);
 for (let i = 0; i < size*size; i++) {
  const bloom = Math.max(0, blooms[i]-.45)*14, tooth = rand()*5+fibres[i]*3, dark = bloom+tooth;
  px[i*4] = 120; px[i*4+1] = 92; px[i*4+2] = 70; px[i*4+3] = Math.round(dark*1.9);
 }
 return px;
}

export function paperLayer() {
 const canvas = document.createElement('canvas');
 canvas.width = canvas.height = PAPER_SIZE;
 canvas.getContext('2d')!.putImageData(new ImageData(paperPixels(), PAPER_SIZE, PAPER_SIZE), 0, 0);
 const sprite = new TilingSprite({ texture: Texture.from(canvas), width: innerWidth, height: innerHeight });
 sprite.eventMode = 'none';
 return {
  sprite,
  // The grain pans with the city but keeps its size at every zoom.
  place(camera: Camera) {
   sprite.width = innerWidth; sprite.height = innerHeight;
   sprite.tilePosition.set(camera.x%PAPER_SIZE, camera.y%PAPER_SIZE);
  },
 };
}
