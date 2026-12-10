import { City } from '../src/core';
import { encodeSaveFile } from '../src/savefile';
import { newState, step } from '../src/sim';

export function workAccessCity(improved = false, layout: 'work-access' | 'district-names' = 'work-access') {
 const city = new City(256), sim = newState(31);
 const n = city.size;
 sim.cityName = improved ? '通勤试验街区（改善后）' : '通勤试验街区';
 for (const [a, b, y] of [[0, 129, 128], [60, 85, 140], [95, 110, 140]])
  for (let x = a; x <= b; x++) city.roads[y*n+x] = y === 128 && x >= 75 && x < 113 ? 2 : 1;
 for (const [x, y, floors] of [[75, 129, 4], [70, 141, 4], [74, 141, 4], [99, 141, 5]])
  city.place('home', x, y, 1, 0, { w: 2, d: 2, floors })!.age = [0, 1, 0];
 for (const x of [113, 116, 119, 122, 125, 128]) city.place('shop', x, 129, 0, 0, { w: 2, d: 2, floors: 4 });
 city.place('shop', 103, 141, 0, 0, { w: 2, d: 2, floors: 1 });
 for (const [x, y] of [[78, 129], [106, 141], [109, 129]]) city.place('utility', x, y);
 city.place(layout === 'district-names' ? 'utility' : 'windmill', 78, 141);
 for (const [x, y] of [[68, 143], [73, 144], [96, 146], [76, 131]]) city.place('park', x, y);
 for (const [x, y] of layout === 'district-names' ? [[66, 141], [81, 141], [96, 141], [71, 129]] : [[96, 141], [71, 129]])
  city.place('police', x, y);
 sim.taxes.r = 20;
 sim.day = 29;
 step(city, sim);
 if (improved) for (const [x, y] of [[72, 126], [75, 126], [81, 138], [65, 138], [72, 138], [100, 138], [102, 138], [104, 138]])
  city.place('shop', x, y, 0, 0, { w: 2, d: 2, floors: 4 });
 // Workers keep their jobs (#355); the improved save is the city once they have found the new nearby ones.
 if (improved) city.workplaces.clear();
 return { city, sim, save: encodeSaveFile({ city: city.serialize(), sim, savedAt: 1 }) };
}
