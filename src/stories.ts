import { occOf, type Building, type City } from './core';
import { hasShop } from './shops';

export const STORY_SALT = 0x57a1c3d9;
export const MAX_STORIES = 2, MAX_STORY_ENDINGS = 8;
export const FINAL_ACT = 3, MIN_STORY_DAYS = 120, MAX_STORY_DAYS = 180;
export const KEEPSAKE_TITLES = ['街角常明', '一街旧友'] as const;
export type Keepsake = { title: string; year: number };
export const sameKeepsake = (a?: Keepsake, b?: Keepsake) => a?.title === b?.title && a?.year === b?.year;
export type StoryChoice = 0 | 1;
export type StoryArc = {
 building: number; started: number; act: number; days: number; wait: number;
 pending: boolean; choice: StoryChoice | null;
};
export type StoryEnding = { building: number; day: number; outcome: 'kept' | 'lost'; title: string | null };
type StoryState = { day: number; storyRng: number; stories: StoryArc[]; storyEndings: StoryEnding[] };

export const storySeed = (seed: number) => (seed ^ STORY_SALT)|0;
const draw = (s: StoryState, n: number) => {
 s.storyRng = (Math.imul(1664525, s.storyRng)+1013904223)|0;
 return Math.floor((s.storyRng>>>0)/4294967296*n);
};
const waitDays = (s: StoryState) => MIN_STORY_DAYS+draw(s, MAX_STORY_DAYS-MIN_STORY_DAYS+1);
export const keepsakeEligible = (b: Building) => hasShop(b.kind) && !b.keepsake;
type StreetAccess = { dist: Uint8Array; entry: Int32Array };
const operating = (city: City, b: Building, {dist, entry}: StreetAccess) => {
 if (!keepsakeEligible(b) || occOf(b)<.5) return false;
 for (let y=b.y; y<b.y+b.d; y++) for (let x=b.x; x<b.x+b.w; x++) {
  const i=y*city.size+x;
  if (dist[i]<=3 && entry[i]>=0) return true;
 }
 return false;
};
const record = (s: StoryState, b: number, outcome: StoryEnding['outcome'], title: string|null) => {
 s.storyEndings = [...s.storyEndings, { building: b, day: s.day, outcome, title }].slice(-MAX_STORY_ENDINGS);
};
export function closeMissingStories(city: City, s: StoryState) {
 if (!s.stories.some(a => !city.buildings.has(a.building))) return;
 s.stories = s.stories.filter(a => {
  if (city.buildings.has(a.building)) return true;
  record(s, a.building, 'lost', null); return false;
 });
}
export function stepStories(city: City, s: StoryState, access: StreetAccess) {
 closeMissingStories(city, s);
 for (const a of s.stories) {
  if (a.pending) continue;
  a.days = operating(city, city.buildings.get(a.building)!, access) ? a.days+1 : 0;
  if (a.days === a.wait) { a.act++; a.pending = true; }
 }
 if (s.day%30 || s.stories.length >= MAX_STORIES) return;
 const active = new Set(s.stories.map(a => a.building));
 const candidates = [...city.buildings.values()].filter(b => !active.has(b.id) && operating(city, b, access));
 if (!candidates.length) return;
 const b = candidates[draw(s, candidates.length)];
 s.stories.push({ building: b.id, started: s.day, act: 0, days: 0, wait: 0, pending: true, choice: null });
}
export function chooseStory(city: City, s: StoryState, ticket: Pick<StoryArc, 'building'|'started'|'act'>, choice: StoryChoice) {
 const a = s.stories.find(a => a.building === ticket.building && a.started === ticket.started && a.act === ticket.act && a.pending);
 const b = a && city.buildings.get(a.building);
 if (!a || !b || !keepsakeEligible(b) || (choice !== 0 && choice !== 1)) return false;
 if (a.act === FINAL_ACT) {
  const title = KEEPSAKE_TITLES[choice];
  city.buildings.set(b.id, { ...b, keepsake: { title, year: Math.floor(s.day/360)+1 } });
  record(s, b.id, 'kept', title);
  s.stories = s.stories.filter(other => other !== a);
 } else {
  a.choice = choice; a.pending = false; a.days = 0; a.wait = waitDays(s);
 }
 return true;
}
