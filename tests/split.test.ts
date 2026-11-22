import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TOOLS, DENSITIES, LAYERS, zoneFor, BAD_HIGH } from '../src/tools';
import { mountShell } from '../src/shell';

test('tools catalogs stay complete and zoneFor maps residential density', () => {
  assert.equal(TOOLS.length, 9);
  assert.equal(DENSITIES.length, 4);
  assert.ok(LAYERS.length >= 5);
  assert.equal(zoneFor('zoneR', 5), 5);
  assert.equal(zoneFor('zoneC', 1), 2);
  assert.equal(zoneFor('select', 1), undefined);
  assert.ok(BAD_HIGH.has('pollution'));
});

test('shell and tools do not import main; main mounts the shell once', () => {
  assert.equal(typeof mountShell, 'function');
  const shell = readFileSync(resolve('src/shell.ts'), 'utf8');
  for (const id of ['id="scene"', 'id="drawer-finance"', 'id="drawer-settings"', 'class="toolbar"', 'id="confirm-dialog"', 'id="welcome"']) {
    assert.ok(shell.includes(id), id);
  }
  const tools = readFileSync(resolve('src/tools.ts'), 'utf8');
  assert.doesNotMatch(tools, /from '\.\/main'|from "\.\/main"/);
  assert.doesNotMatch(shell, /from '\.\/main'|from "\.\/main"/);
  const main = readFileSync(resolve('src/main.ts'), 'utf8');
  assert.match(main, /mountShell\(\)/);
  assert.doesNotMatch(main, /#app'\)!\.innerHTML=/);
});

test('architecture note documents ownership', () => {
  const doc = readFileSync(resolve('docs/architecture.md'), 'utf8');
  assert.match(doc, /Worker/);
  assert.match(doc, /tools\.ts/);
  assert.match(doc, /shell\.ts/);
  assert.match(doc, /#10/);
});

test('entrypoint stays within 600 lines and focused UI modules never import it', () => {
  const main = readFileSync(resolve('src/main.ts'), 'utf8');
  assert.ok(main.trimEnd().split('\n').length <= 600);
  for (const name of ['toolsui', 'scene', 'cityui']) {
    assert.match(main, new RegExp(`from './${name}'`));
    assert.doesNotMatch(readFileSync(resolve(`src/${name}.ts`), 'utf8'), /from ['"]\.\/main['"]/);
  }
});
