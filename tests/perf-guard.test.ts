import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadScenario, statsOf } from '../src/perf';
import { step } from '../src/sim';
import { analysisBuffers } from '../src/simhost';

function measureDemo() {
  const { city, sim } = loadScenario('demo');
  for (let day = 0; day < 10; day++) step(city, sim);

  const stepMs: number[] = [];
  let analysisBytes = 0;
  for (let day = 0; day < 40; day++) {
    const start = process.threadCpuUsage();
    const { analysis } = step(city, sim);
    const { user, system } = process.threadCpuUsage(start);
    stepMs.push((user + system) / 1000);
    analysisBytes = Math.max(analysisBytes, analysisBuffers(analysis).reduce((bytes, buffer) => bytes + buffer.byteLength, 0));
  }

  return { p50: statsOf(stepMs).p50, analysisBytes };
}

test('demo single-day step and daily analysis buffers stay within budget', () => {
  const stepLimitMs = 27;
  const analysisLimitBytes = 11_108_352;
  const p50s: number[] = [];
  for (let round = 0; round < 3; round++) {
    const { p50, analysisBytes } = measureDemo();
    assert.ok(analysisBytes <= analysisLimitBytes, `demo analysis buffers: ${analysisBytes} bytes, limit: ${analysisLimitBytes} bytes`);
    if (p50 <= stepLimitMs) return;
    p50s.push(p50);
  }
  assert.fail(`demo step CPU p50: ${Math.min(...p50s)} ms, limit: ${stepLimitMs} ms (rounds: ${p50s.join(', ')} ms)`);
});
