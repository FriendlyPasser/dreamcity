import { createDemo, housesPeople, ZONE_OF } from '../src/core';
import { newState, step } from '../src/sim';
import { encodeSaveFile } from '../src/savefile';

// Two neighbourhoods, played from founding through two spring settlements. No fabricated ledger/report fields.
export function lifeCity() {
 const city = createDemo(), sim = newState(7);
 sim.cityName = '春风街区'; sim.money = 150000;
 for (const b of [...city.buildings.values()]) {
  if (housesPeople(ZONE_OF[b.kind])) b.age = b.x < 128 ? [.45, .5, .05] : [.05, .25, .7];
  if (b.kind === 'clinic') city.remove(b.id);
 }
 for (let day = 0; day <= 540; day++) step(city, sim);
 return { city, sim, save: encodeSaveFile({ city: city.serialize(), sim, savedAt: 1 }) };
}
