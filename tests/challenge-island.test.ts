// The island is the longest scripted play, so it runs in its own file beside challenges.test.ts.
import test from 'node:test';
import { challengeById } from '../src/challenges';
import { assertPlaysThrough } from './challenge-play';

test('challenge balance: the scripted player completes the island, in its reference months, without breaking a rule', () => {
 assertPlaysThrough(challengeById('island')!);
});
