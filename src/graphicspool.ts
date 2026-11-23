import { BigPool, GraphicsContextRenderData, RendererType, canvasUtils } from 'pixi.js';
import { boundTintCaches } from './canvastint';

// Pixi pools the per-Graphics render data, and each pooled entry keeps a batcher whose vertex and
// index buffers only ever grow. Any small Graphics that is redrawn can pick up an entry last used by
// a large ground chunk, so every entry drifts to the largest chunk's size (about 9 MiB each here),
// along with its WebGL buffers. Renderer memory grew past 7 GiB until Chrome crashed (#228).
// Entries grown past a limit are destroyed instead of pooled; the next user builds a right-sized one.
export const RENDER_DATA_KEEP_BYTES = 256 * 1024;

interface RenderData { batcher?: { attributeBuffer?: { size: number } | null; indexBuffer?: { byteLength: number } | null } | null; destroy(): void }
interface Pool { return(item: object): void }

export function renderDataBytes(d: RenderData) {
 const b = d.batcher;
 return (b?.attributeBuffer?.size ?? 0) + (b?.indexBuffer?.byteLength ?? 0);
}

const bounded = new WeakSet<Pool>();
export function boundGraphicsRenderData(pool: Pool = BigPool, Data: abstract new (...a: never[]) => RenderData = GraphicsContextRenderData as never, limit = RENDER_DATA_KEEP_BYTES) {
 if (bounded.has(pool)) return;
 bounded.add(pool);
 const give = pool.return.bind(pool);
 pool.return = item => {
  if (item instanceof Data && renderDataBytes(item) > limit) item.destroy();
  else give(item);
 };
}

export function boundPixiCaches(renderer: { type: number }) {
 if (renderer.type === RendererType.CANVAS) boundTintCaches(canvasUtils as never);
 boundGraphicsRenderData();
}
