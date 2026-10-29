import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const root = resolve(import.meta.dirname, '..');

test('desktop versions align and CSP is tightened', () => {
  const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
  const tauri = JSON.parse(readFileSync(resolve(root, 'src-tauri/tauri.conf.json'), 'utf8'));
  const cargo = readFileSync(resolve(root, 'src-tauri/Cargo.toml'), 'utf8');
  assert.equal(pkg.version, tauri.version);
  assert.match(cargo, new RegExp(`^version\\s*=\\s*"${pkg.version}"`, 'm'));
  assert.equal(typeof tauri.app.security.csp, 'string');
  assert.match(tauri.app.security.csp, /default-src 'self'/);
  assert.match(tauri.app.security.csp, /worker-src/);
  assert.match(tauri.app.security.csp, /wasm-unsafe-eval/);
  const caps = JSON.parse(readFileSync(resolve(root, 'src-tauri/capabilities/default.json'), 'utf8'));
  assert.deepEqual(caps.permissions, ['core:default']);
  assert.ok(tauri.app.windows[0].minWidth >= 960);
  assert.ok(tauri.app.windows[0].minHeight >= 600);
});

test('desktop-check script passes after build', () => {
  // build may already be warm; script requires dist/
  const r = spawnSync('npx', ['tsx', 'scripts/desktop-check.ts'], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /desktop-check 通过/);
});

test('release checklist documents Mac hand-off', () => {
  const doc = readFileSync(resolve(root, 'docs/desktop-release.md'), 'utf8');
  assert.match(doc, /庆民/);
  assert.match(doc, /签名/);
  assert.match(doc, /IndexedDB/);
  assert.match(doc, /960×600/);
});
