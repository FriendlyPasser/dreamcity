import { createChallenge, startChallenge } from '../src/challenges';
import { newState } from '../src/sim';
import { encodeSaveFile } from '../src/savefile';

export function emptyBusChallenge() {
 const city = createChallenge('buses'), sim = newState(7);
 startChallenge(sim, 'buses'); sim.cityName = '公交客流观察';
 sim.lines = [[[118, 126], [136, 126], [145, 129]], [[118, 129], [127, 129], [145, 126]]].map((points, k) => ({
  id: k+1, name: `${k+1} 路`, color: k ? 0x4f8fd6 : 0xe0735f,
  stops: points.map(([x, y]) => city.place('stop', x, y)!.id),
 }));
 sim.nextLine = 3;
 return encodeSaveFile({ city: city.serialize(), sim, savedAt: 1 });
}
