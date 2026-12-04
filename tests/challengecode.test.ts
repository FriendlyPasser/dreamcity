import { test } from 'node:test';
import assert from 'node:assert/strict';
import { challengeCode, readChallengeCode, shareableChallengeCode } from '../src/challengecode';
import { CHALLENGES, createChallenge } from '../src/challenges';
import { MAP_SIZE, WATER } from '../src/core';
import { createNew } from '../src/terrain';

test('share codes identify every fixed challenge, even when two maps use the same seed', () => {
 const codes = CHALLENGES.map(({ id }) => challengeCode(id));
 assert.equal(new Set(codes).size, CHALLENGES.length);
 assert.equal(challengeCode('shoestring'), 'DC1-SHOESTRING-XJ');
 for (const { id } of CHALLENGES) {
  assert.equal(readChallengeCode(challengeCode(id)), id);
  assert.equal(readChallengeCode(`  ${challengeCode(id).toLowerCase()}\n`), id);
 }
});

test('share codes reject unknown maps, versions, mismatched seeds and malformed text', () => {
 for (const code of ['', 'DC1-SHOESTRING', 'DC1-COAST-XJ', 'DC1-OTHER-XJ', 'DC2-SHOESTRING-XJ',
  'DC1-SHOESTRING-0XJ', 'DC1-SHOESTRING- XJ', 'DC1-SHOESTRING-XJ-EXTRA']) {
  assert.equal(readChallengeCode(code), null, code);
 }
});

test('only current challenge layouts can be shared, but ordinary city progress does not affect the code', () => {
 for (const { id } of CHALLENGES) {
  const city = createChallenge(id);
  city.open.fill(1);
  city.roads.fill(0);
  assert.equal(shareableChallengeCode(city, id), challengeCode(id));
 }
 const island = createChallenge('island');
 island.terrain[84 * MAP_SIZE + 84] = WATER;
 assert.equal(shareableChallengeCode(island, 'island'), null, 'an older island has different terrain despite its identical seed');
 assert.equal(shareableChallengeCode(createNew(MAP_SIZE, { preset: 'plain', seed: 1207 }), ''), null);
});
