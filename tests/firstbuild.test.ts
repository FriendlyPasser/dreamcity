import test from 'node:test';
import assert from 'node:assert/strict';
import { onCityReplace, onSpeedChange, shouldAutoResumeOnAutoBuild, shouldAutoResumeOnEdit, type StartPauseState } from '../src/firstbuild';

test('new city starts paused, preserves previous speed for switch-back, and auto-resumes on first successful construction edit', () => {
  const initial: StartPauseState = { waiting: false, speed: 3, lastSpeed: 3 };
  const started = onCityReplace(initial, true);
  assert.deepEqual(started, { waiting: true, speed: 0, lastSpeed: 3 });

  // Switching back without building restores the previous speed (3x).
  assert.deepEqual(onCityReplace(started, false), { waiting: false, speed: 3, lastSpeed: 3 });

  // Failed construction edits and non-construction edits keep the city paused.
  assert.equal(shouldAutoResumeOnEdit(started, 'road', false), false);
  assert.equal(shouldAutoResumeOnEdit(started, 'clear', true), false);
  assert.equal(shouldAutoResumeOnEdit(started, 'taxes', true), false);
  assert.equal(shouldAutoResumeOnEdit(started, 'rename', true), false);
  assert.equal(shouldAutoResumeOnEdit(started, 'borrow', true), false);

  // Successful construction edits trigger auto-resume to 1x.
  for (const kind of ['road', 'zone', 'service', 'tree', 'stop', 'lane', 'track', 'tunnel', 'expand']) {
    assert.equal(shouldAutoResumeOnEdit(started, kind, true), true, kind);
  }

  // Once resumed to 1x, waiting clears so a later manual pause is respected.
  const resumed = onSpeedChange(started, 1);
  assert.deepEqual(resumed, { waiting: false, speed: 1, lastSpeed: 1 });
  const pausedAgain = onSpeedChange(resumed, 0);
  assert.deepEqual(pausedAgain, { waiting: false, speed: 0, lastSpeed: 1 });
  assert.equal(shouldAutoResumeOnEdit(pausedAgain, 'road', true), false);
});

test('manual speed selection before first build clears waiting and is respected', () => {
  const started = onCityReplace({ waiting: false, speed: 1, lastSpeed: 1 }, true);
  const manualFast = onSpeedChange(started, 2);
  assert.deepEqual(manualFast, { waiting: false, speed: 2, lastSpeed: 2 });
  assert.equal(shouldAutoResumeOnEdit(manualFast, 'road', true), false);

  const manualPause = onSpeedChange(manualFast, 0);
  assert.deepEqual(manualPause, { waiting: false, speed: 0, lastSpeed: 2 });
  assert.equal(shouldAutoResumeOnEdit(manualPause, 'road', true), false);
});

test('photo-mode setSpeed(0) while waiting preserves waiting; switching to challenge/demo restores running', () => {
  const started = onCityReplace({ waiting: false, speed: 1, lastSpeed: 1 }, true);
  const duringPhoto = onSpeedChange(started, 0);
  assert.deepEqual(duringPhoto, { waiting: true, speed: 0, lastSpeed: 1 });

  // Starting a challenge/demo/scenario from an untouched auto-paused new city restores 1x.
  const challengeFromAutoPause = onCityReplace(started, false);
  assert.deepEqual(challengeFromAutoPause, { waiting: false, speed: 1, lastSpeed: 1 });

  // Starting a challenge/demo from a manually paused city preserves the manual pause.
  const manuallyPaused: StartPauseState = { waiting: false, speed: 0, lastSpeed: 2 };
  const challengeFromManualPause = onCityReplace(manuallyPaused, false);
  assert.deepEqual(challengeFromManualPause, { waiting: false, speed: 0, lastSpeed: 2 });

  // Enabling auto-build auto-resumes an untouched auto-paused new city, but respects manual pause.
  assert.equal(shouldAutoResumeOnAutoBuild(started), true);
  assert.equal(shouldAutoResumeOnAutoBuild(manuallyPaused), false);
  assert.equal(shouldAutoResumeOnAutoBuild({ waiting: false, speed: 1, lastSpeed: 1 }), false);
});
