import { City } from '../src/core';
import { transitDistrict } from '../src/balance';
import { encodeSaveFile } from '../src/savefile';

export function transitLayerCity() {
 const { city: source, sim } = transitDistrict(5000, 'metro'), city = new City(256), offset = 64;
 for (let y = 0; y < source.size; y++) for (const field of ['roads', 'zones', 'terrain'] as const) city[field].set(source[field].subarray(y*source.size, (y+1)*source.size), (y+offset)*city.size+offset);
 city.setBuildings([...source.buildings.values()].map(b => ({ ...b, x: b.x+offset, y: b.y+offset })), source.nextId);
 const index = (i: number) => (Math.floor(i/source.size)+offset)*city.size+i%source.size+offset;
 sim.tracks = sim.tracks.map(index); sim.tunnels = sim.tunnels.map(index); sim.lanes = sim.lanes.map(index);
 for (let x = 192; x < city.size; x++) city.roads[112*city.size+x] = 1;
 city.open.fill(1); sim.cityName = '多方式换乘·公共交通图层';
 return encodeSaveFile({ city: city.serialize(), sim, savedAt: 1 });
}
