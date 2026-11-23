// Pixi's canvas renderer (used when WebGL is unavailable) keeps a tinted copy of a texture
// for every tint colour it was ever drawn with and never drops one. The day/night light
// retints every building each frame, so the renderer process grew until Chrome crashed (#222).
// Keep only the few most recently used tinted copies per texture.
type Cache = Record<string, unknown>;
type Holder = { tintCache?: Cache; patternCache?: Cache };
export interface TintUtils {
 getTintedCanvas: (sprite: { texture: Holder }, color: any) => unknown;
 getTintedPattern: (texture: Holder, color: any) => unknown;
}
export const TINT_KEEP = 4;

export function trimTints(cache: Cache | undefined, used: unknown, keep = TINT_KEEP) {
 if (!cache) return;
 const key = Object.keys(cache).find(k => cache[k] === used);
 if (key !== undefined) { delete cache[key]; cache[key] = used; }
 const keys = Object.keys(cache);
 for (let i = 0; i < keys.length - keep; i++) {
  const old = cache[keys[i]] as { width?: number; height?: number } | null;
  delete cache[keys[i]];
  if (old && typeof old.width === 'number') { old.width = 0; old.height = 0; }
 }
}

const bounded = new WeakSet<TintUtils>();
export function boundTintCaches(utils: TintUtils, keep = TINT_KEEP) {
 if (bounded.has(utils)) return;
 bounded.add(utils);
 const canvas = utils.getTintedCanvas, pattern = utils.getTintedPattern;
 utils.getTintedCanvas = (sprite, color) => { const c = canvas(sprite, color); trimTints(sprite.texture.tintCache, c, keep); return c; };
 utils.getTintedPattern = (texture, color) => { const p = pattern(texture, color); trimTints(texture.patternCache, p, keep); return p; };
}
