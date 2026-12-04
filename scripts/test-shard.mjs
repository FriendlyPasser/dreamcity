// Runs one CI shard of `npm test`: `node scripts/test-shard.mjs <index> <total>`.
// Node's own --test-shard deals sorted files round-robin, which put the two slowest files in the same shard.
// Here the known slow files are dealt longest-first to the least-loaded shard; a stale table only skews the balance.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';

// Seconds on a 2-core GitHub runner (PR #336). Files not listed count as TYPICAL.
const SLOW = {
  'loan-calibration': 122, 'challenge-island': 101, 'challenges': 90, 'density-balance': 90, 'perf': 65,
  'autobuild': 65, 'garbage-balance': 60, 'i18n': 45, 'm5': 40, 'outside': 40, 'industry': 40,
};
const TYPICAL = 4;

const [index, total] = process.argv.slice(2).map(Number);
if (!(total >= 1 && index >= 1 && index <= total)) throw new Error('usage: node scripts/test-shard.mjs <index> <total>');

const files = readdirSync('tests').filter(f => f.endsWith('.test.ts')).sort()
  .map(f => ({ path: `tests/${f}`, cost: SLOW[f.slice(0, -'.test.ts'.length)] ?? TYPICAL }))
  .sort((a, b) => b.cost - a.cost);
const shards = Array.from({ length: total }, () => ({ cost: 0, files: [] }));
for (const f of files) {
  const lightest = shards.reduce((a, b) => (b.cost < a.cost ? b : a));
  lightest.cost += f.cost; lightest.files.push(f.path);
}
const mine = shards[index - 1];
console.log(`shard ${index}/${total}: ${mine.files.length} files, ~${mine.cost}s estimated`);
const r = spawnSync(process.execPath, ['--import', 'tsx', '--test', '--test-concurrency=2', ...mine.files], { stdio: 'inherit' });
process.exit(r.status ?? 1);
