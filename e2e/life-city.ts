import { createDemo, housesPeople, ZONE_OF } from '../src/core';
import { newState, step } from '../src/sim';
import { eventCandidates, forceEvent, resolveSoftEvent, softById } from '../src/events';
import { encodeSaveFile } from '../src/savefile';

const AGE_EVENTS = ['school_entry', 'coming_age', 'wedding', 'golden_wedding'];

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
  step(city, sim);
 }
 // Floor upgrades no longer invent residents, so golden-wedding lots dilute and that event stops
 // being available year-round. January/March still have coming-of-age and school-entry spots, but
 // a 60-day cooldown after everyday events often skips those months. At the first month-end that
 // still has a real eligible age event, present it (forceEvent is the existing test hook).
 if (waitForEvent) for (let day = 541; day < 1500; day++) {
  if (sim.pendingEvent) {
   if (AGE_EVENTS.includes(sim.pendingEvent)) break;
   resolveSoftEvent(sim, softById(sim.pendingEvent)!.choices[0].id, city);
  }
  step(city, sim);
  if (AGE_EVENTS.includes(sim.pendingEvent ?? '')) break;
  if (sim.day%30 === 0) {
   if (sim.pendingEvent) resolveSoftEvent(sim, softById(sim.pendingEvent)!.choices[0].id, city);
   const ev = eventCandidates(city, sim).find(x => AGE_EVENTS.includes(x.e.id));
   if (ev && forceEvent(city, sim, ev.e.id)) break;
  }
 }
 return { city, sim, save: encodeSaveFile({ city: city.serialize(), sim, savedAt: 1 }) };
}
