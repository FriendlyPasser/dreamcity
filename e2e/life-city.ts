import { createDemo, housesPeople, ZONE_OF } from '../src/core';
import { newState, step } from '../src/sim';
import { resolveSoftEvent, softById } from '../src/events';
import { encodeSaveFile } from '../src/savefile';
import { declineWish } from '../src/wishes';

// Two neighbourhoods, played from founding through two spring settlements. No fabricated ledger/report fields.
export function lifeCity(waitForEvent = false) {
 const city = createDemo(), sim = newState(7);
 sim.cityName = '春风街区'; sim.money = 150000;
 for (const b of [...city.buildings.values()]) {
  if (housesPeople(ZONE_OF[b.kind])) b.age = b.x < 128 ? [.45, .5, .05] : [.05, .25, .7];
  if (b.kind === 'clinic') city.remove(b.id);
 }
 for (let day = 0; day <= 540; day++) {
  if (sim.pendingEvent) resolveSoftEvent(sim, softById(sim.pendingEvent)!.choices[0].id, city);
  if (!sim.wishes.some(w => w.kind === 'elder')) for (const w of [...sim.wishes]) declineWish(sim, w.id);
  step(city, sim);
 }
 if (waitForEvent) for (let day = 541; day < 1000; day++) {
  if (sim.pendingEvent) resolveSoftEvent(sim, softById(sim.pendingEvent)!.choices[0].id, city);
  step(city, sim);
  if (['school_entry', 'coming_age', 'wedding', 'golden_wedding'].includes(sim.pendingEvent ?? '')) break;
 }
 return { city, sim, save: encodeSaveFile({ city: city.serialize(), sim, savedAt: 1 }) };
}
