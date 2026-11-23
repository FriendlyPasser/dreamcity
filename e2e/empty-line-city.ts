import { createBareCity } from '../src/terrain';
import { census, newState, pinFree } from '../src/sim';
import { encodeSaveFile } from '../src/savefile';

export function emptyLineCity() {
 const city = createBareCity(256, { preset: 'valley', seed: 31, nature: 1 }), n = city.size, sim = newState(31);
 city.roads.fill(0);
 city.open.fill(1);
 sim.free = 1; pinFree(sim); sim.cityName = '河谷通勤测试城'; sim.tutorial = -1;
 for (let x = 144; x <= 158; x++) city.roads[127*n+x] = 1;
 for (let x = 163; x <= 185; x++) city.roads[127*n+x] = 1;
 for (const x of [145, 148, 152, 155]) city.place('home', x, 128, 1, 0, { w: 2, d: 2, floors: 3 });
 for (const x of [178, 181]) city.place('shop', x, 128, 2, 0, { w: 2, d: 2, floors: 1 })!.occ = .08;
 for (let x = 150; x <= 176; x++) sim.tunnels.push(125*n+x);
 const [home, far] = [150, 166, 176].map(x => city.place('metrostation', x, 125, 0, 0, { w: 2, d: 2, floors: 1 })!.id);
 sim.lines = [{ id: 1, name: '地铁 1 号线', color: 0x8c60c0, mode: 'metro', stops: [home, far] }];
 sim.nextLine = 2;
 const { pop, cJobs, iJobs } = census(city);
 sim.pop = pop; sim.jobs = cJobs+iJobs;
 return encodeSaveFile({ city: city.serialize(), sim, savedAt: 1 });
}
