import { challengeById, createChallenge, type ChallengeId } from './challenges';
import { MAP_SIZE, type City } from './core';

// The version identifies the fixed starting layouts and rules; if those change, old codes must not silently use the new start.
const PREFIX = 'DC1';

export function challengeCode(id: ChallengeId): string {
 const { land } = challengeById(id)!;
 return `${PREFIX}-${id.toUpperCase()}-${land.seed.toString(36).toUpperCase()}`;
}

export function readChallengeCode(input: string): ChallengeId | null {
 const code = input.trim().toUpperCase(), [, map] = code.split('-', 2);
 const challenge = challengeById(map?.toLowerCase() ?? '');
 return challenge && challengeCode(challenge.id) === code ? challenge.id : null;
}

export function shareableChallengeCode(city: City, id: string): string | null {
 const challenge = challengeById(id), land = city.land;
 if (!challenge || city.size !== MAP_SIZE || !land || land.nature ||
     land.preset !== challenge.land.preset || land.seed !== challenge.land.seed) return null;
 // Some older challenge saves use a different layout with the same seed. Terrain, unlike roads and open blocks, is immutable.
 const start = createChallenge(challenge.id);
 return city.terrain.every((tile, i) => tile === start.terrain[i]) ? challengeCode(challenge.id) : null;
}
