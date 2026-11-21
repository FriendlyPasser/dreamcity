import { City, WATER } from '../src/core';
import { newState, pinFree, step } from '../src/sim';
import { encodeSaveFile } from '../src/savefile';

export function tourismCity() {
 const city = new City(256), sim = newState(31);
 sim.free = 1; pinFree(sim); sim.cityName = '河风小城';
 for (let y = 0; y < 256; y++) for (let x = 10; x < 17; x++) city.terrain[y*256+x] = WATER;
 for (let x = 0; x < 10; x++) city.roads[113*256+x] = 1;
 for (let x = 3; x < 10; x++) city.roads[112*256+x] = 1;
 for (let x = 3; x < 6; x++) city.roads[110*256+x] = 1;
 for (let y = 110; y <= 113; y++) city.roads[y*256+3] = 1;
 for (let x = 17; x < 34; x++) for (const y of [112, 113]) city.roads[y*256+x] = 1;
 city.place('gallery', 3, 107);
 city.place('utility', 3, 114);
 city.place('home', 6, 114, 2, 0, { w: 2, d: 2, floors: 6 });
 city.place('home', 8, 114, 3, 0, { w: 2, d: 2, floors: 4 });
 city.place('factory', 17, 114, 0, 0, { w: 2, d: 2, floors: 4 });
 for (const x of [20, 23]) city.place('shop', x, 114, 1, 0, { w: 2, d: 2, floors: 1 });
 city.place('utility', 26, 114);
 city.place('park', 6, 117); city.place('park', 20, 117);
 for (const [x, y] of [[3, 117], [5, 120], [8, 120], [9, 108], [18, 108], [22, 110], [26, 118]]) city.place('tree', x, y, 1);
 for (let d = 0; d < 2; d++) step(city, sim);
 return encodeSaveFile({ city: city.serialize(), sim, savedAt: 1 });
}
