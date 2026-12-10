import { City } from '../src/core';
import { sampleIncidents } from '../src/incidents';
import { encodeSaveFile } from '../src/savefile';
import { analyze, newState, pinFree, step } from '../src/sim';

export function incidentCity() {
 const city = new City(256), sim = newState();
 sim.free = 1;
 pinFree(sim);
 sim.cityName = '消防演练';
 for (let x = 112; x <= 136; x++) city.roads[128*city.size+x] = 1;
 city.place('fire', 119, 126);
 const home = city.place('home', 126, 126)!;
 const a = analyze(city, sim);
 while (!sampleIncidents(city, 0, sim.rng, a.landValue, a.response).some(e => e.kind === 'fire' && e.id === home.id)) sim.rng++;
 const save = encodeSaveFile({ city: city.serialize(), sim, savedAt: 1 });
 const time = step(city, sim).analysis.emergencyTrips[0].depart;
 return { save, time };
}
