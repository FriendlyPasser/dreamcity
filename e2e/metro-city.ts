import { City, WATER } from '../src/core';
import { newState, pinFree, step } from '../src/sim';
import { encodeSaveFile } from '../src/savefile';

export function metroCity() {
 const city = new City(256), sim = newState(31);
 sim.free = 1; pinFree(sim); sim.cityName = '两岸地铁小城';
 for (let y = 0; y < 256; y++) for (let x = 110; x < 117; x++) city.terrain[y*256+x] = WATER;
 for (const y of [112, 113]) {
  for (let x = 102; x < 110; x++) city.roads[y*256+x] = 1;
  for (let x = 117; x < 131; x++) city.roads[y*256+x] = 1;
 }
 city.place('utility', 102, 114);
 city.place('home', 106, 114, 2, 0, { w: 2, d: 2, floors: 6 });
 city.place('home', 108, 114, 3, 0, { w: 2, d: 2, floors: 4 });
 city.place('factory', 117, 114, 0, 0, { w: 2, d: 2, floors: 4 });
 for (const x of [120, 123]) city.place('shop', x, 114, 1, 0, { w: 2, d: 2, floors: 1 });
 city.place('utility', 127, 114);
 city.place('park', 106, 117); city.place('park', 120, 117);
 for (const [x, y] of [[103, 110], [105, 108], [108, 108], [118, 108], [122, 108], [126, 110]]) city.place('tree', x, y, 1);
 for (let d = 0; d < 2; d++) step(city, sim);
 return encodeSaveFile({ city: city.serialize(), sim, savedAt: 1 });
}
