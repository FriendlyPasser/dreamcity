import test from 'node:test';
import assert from 'node:assert/strict';
import { BigPool, GraphicsContextRenderData, ViewableBuffer } from 'pixi.js';
import { boundGraphicsRenderData, renderDataBytes, RENDER_DATA_KEEP_BYTES } from '../src/graphicspool';

class Data {
 destroyed = 0;
 batcher: { attributeBuffer: { size: number }; indexBuffer: Uint32Array } | null;
 constructor(attr: number, index: number) { this.batcher = { attributeBuffer: { size: attr }, indexBuffer: new Uint32Array(index / 4) }; }
 destroy() { this.destroyed++; this.batcher = null; }
}
const fakePool = () => { const kept: object[] = []; return { kept, pool: { return(item: object) { kept.push(item); } } }; };

test('render data grown past the limit is destroyed instead of pooled', () => {
 const { kept, pool } = fakePool();
 boundGraphicsRenderData(pool, Data, 1024);
 const big = new Data(1024, 512);
 pool.return(big);
 assert.equal(big.destroyed, 1);
 assert.deepEqual(kept, []);
});

test('small render data and other pooled objects are still pooled', () => {
 const { kept, pool } = fakePool();
 boundGraphicsRenderData(pool, Data, 1024);
 const small = new Data(512, 256), other = { batcher: { attributeBuffer: { size: 1 << 30 } } };
 pool.return(small);
 pool.return(other);
 assert.equal(small.destroyed, 0);
 assert.deepEqual(kept, [small, other]);
});

test('wrapping the same pool twice does not stack', () => {
 const { kept, pool } = fakePool();
 boundGraphicsRenderData(pool, Data, 1024);
 const once = pool.return;
 boundGraphicsRenderData(pool, Data, 1024);
 assert.equal(pool.return, once);
 pool.return(new Data(8, 8));
 assert.equal(kept.length, 1);
});

test('measures the buffers Pixi render data actually holds', () => {
 assert.equal(typeof GraphicsContextRenderData.prototype.destroy, 'function');
 assert.equal(typeof BigPool.return, 'function');
 const attributeBuffer = new ViewableBuffer(RENDER_DATA_KEEP_BYTES), indexBuffer = new Uint32Array(1024);
 assert.equal(renderDataBytes({ batcher: { attributeBuffer, indexBuffer }, destroy() {} }), RENDER_DATA_KEEP_BYTES + 4096);
 assert.equal(renderDataBytes({ batcher: null, destroy() {} }), 0);
});
