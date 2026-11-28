// Weather haze (#276): in rain or snow the top of the screen, the far end of the city, greys over while the foreground keeps
// its colours. A vertical gradient over the whole picture whose strength follows the weather. Picture only.
import { Sprite, Texture } from 'pixi.js';

// Haze strength 0..1 for a weather mix: rain fogs more than snow, cloud alone not at all.
export const hazeOf = (w: { rain: number; snow: number }) => Math.min(1, w.rain*.6+w.snow*.35);

export function hazeLayer() {
 const canvas = document.createElement('canvas');
 canvas.width = 4; canvas.height = 256;
 const ctx = canvas.getContext('2d')!, grad = ctx.createLinearGradient(0, 0, 0, 256);
 grad.addColorStop(0, 'rgba(214,218,228,0.95)'); grad.addColorStop(.3, 'rgba(214,218,228,0.55)'); grad.addColorStop(.7, 'rgba(214,218,228,0)');
 ctx.fillStyle = grad; ctx.fillRect(0, 0, 4, 256);
 const sprite = new Sprite(Texture.from(canvas));
 sprite.eventMode = 'none';
 return {
  sprite,
  update(w: { rain: number; snow: number }) {
   const a = hazeOf(w);
   sprite.visible = a > .01; sprite.alpha = a;
   if (sprite.visible) { sprite.width = innerWidth; sprite.height = innerHeight; }
  },
 };
}
