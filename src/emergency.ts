import type { City } from './core';
import { driveFleetLeg, FleetPool } from './fleet';
import { INCIDENT, stationAccess, stationService, type IncidentDispatch, type IncidentKind } from './incidents';
import { motorRoad, ROAD_LEVELS } from './roads';
import { commutePeriod } from './streetmotion';
import { buildingAccess, findPath, MINUTES_PER_TILE } from './traffic';

export type EmergencyTrip = {
 kind: IncidentKind; building: number; station: number; slot: number;
 path: number[]; back: number[]; depart: number; arrive: number; leave: number; home: number;
};
export type EmergencyReplay = EmergencyTrip & { period: ReturnType<typeof commutePeriod> };

const SCENE_MINUTES = 8, DAY_MINUTES = 1440;
const FASTEST_ROAD = Math.min(ROAD_LEVELS[1].time, ROAD_LEVELS[2].time, ROAD_LEVELS[3].time);

export function emergencyVehicles(kind: string, budget: number, staff: number) {
 if (!stationService(kind)) return 0;
 const roster = kind === 'firehq' || kind === 'policehq' || kind === 'hospital' ? 4 : 2;
 return Math.ceil(Math.round(roster*budget)*staff);
}

export function emergencyFleet(city: City, access: Int32Array, comp: Int32Array, cost: Float32Array,
 budget: (kind: IncidentKind) => number, staff: (id: number) => number) {
 const pool = new FleetPool();
 const stations: { id: number; road: number; kind: IncidentKind }[] = [], trips: EmergencyTrip[] = [];
 let loaded = false;
 const minutes = (path: readonly number[]) => DAY_MINUTES-driveFleetLeg(path, 0, DAY_MINUTES, (_, to) => (cost[to] || 1)*MINUTES_PER_TILE).left;
 const dispatch: IncidentDispatch = (kind, b, estimated) => {
  if (estimated === null) return null;
  if (!loaded) {
   loaded = true;
   for (const station of city.buildings.values()) {
    const k = stationService(station.kind);
    if (!k || station.damagedDays) continue;
    const vehicles = emergencyVehicles(station.kind, budget(k), staff(station.id)), road = stationAccess(city, station, access);
    if (!vehicles || road < 0) continue;
    stations.push({ id: station.id, road, kind: k });
    pool.add(station.id, vehicles);
   }
  }
  const to = buildingAccess(city, b, access);
  if (to < 0) return null;
  const n = city.size, tx = to%n, ty = (to/n)|0;
  const candidates: { station: typeof stations[number]; slot: number; ready: number; earliest: number }[] = [];
  for (const station of stations) {
   if (station.kind !== kind || comp[station.road] !== comp[to]) continue;
   const { slot, minute } = pool.next(station.id)!;
   const steps = Math.abs(station.road%n-tx)+Math.abs(((station.road/n)|0)-ty);
   candidates.push({ station, slot, ready: minute, earliest: minute+INCIDENT.dispatchMinutes+steps*FASTEST_ROAD*MINUTES_PER_TILE });
  }
  candidates.sort((a, b) => Number(a.ready > 0)-Number(b.ready > 0) || a.earliest-b.earliest);
  let best: EmergencyTrip | undefined, busy = false;
  for (const { station, slot, ready, earliest } of candidates) {
   if (best && (!busy && ready > 0 || earliest > best.arrive)) break;
   const path = findPath(city, cost, station.road, to, motorRoad, FASTEST_ROAD);
   if (!path) continue;
   const depart = ready+INCIDENT.dispatchMinutes, arrive = depart+minutes(path);
   if (arrive >= DAY_MINUTES || best && (arrive > best.arrive || arrive === best.arrive && station.id > best.station)) continue;
   const back = findPath(city, cost, to, station.road, motorRoad, FASTEST_ROAD)!;
   const leave = arrive+SCENE_MINUTES, home = leave+minutes(back);
   if (home < DAY_MINUTES) {
    best = { kind, building: b.id, station: station.id, slot, path, back, depart, arrive, leave, home };
    busy = ready > 0;
   }
  }
  if (!best) return null;
  pool.reserve(best.station, best.slot, best.home);
  trips.push(best);
  return best.arrive;
 };
 return { dispatch, trips };
}

export function replayEmergencyTrips(trips: readonly EmergencyTrip[], day: number): EmergencyReplay[] {
 const groups = new Map<string, EmergencyTrip[]>();
 for (const trip of trips) {
  const key = `${trip.station}:${trip.slot}`, group = groups.get(key);
  if (group) group.push(trip);
  else groups.set(key, [trip]);
 }
 const out: EmergencyReplay[] = [];
 for (const group of groups.values()) {
  const first = group[0], max = group.at(-1)!.home-first.depart;
  const scale = Math.min(.7/max, .2/SCENE_MINUTES);
  const phase = ((Math.imul(day+1, 1337) ^ Math.imul(first.building, 2654435761)) >>> 0)/2**32;
  const start = .05+phase*(.9-max*scale);
  const at = (m: number) => start+(m-first.depart)*scale;
  const period = commutePeriod(start);
  for (const trip of group) out.push({ ...trip, period, depart: at(trip.depart), arrive: at(trip.arrive), leave: at(trip.leave), home: at(trip.home) });
 }
 return out;
}

export function emergencyPosition(trip: EmergencyTrip, phase: number) {
 if (phase < trip.depart || phase > trip.home) return;
 if (phase < trip.arrive) return { path: trip.path, pos: (trip.path.length-1)*(phase-trip.depart)/(trip.arrive-trip.depart), scene: false, returning: false };
 if (phase <= trip.leave) return { path: trip.path, pos: trip.path.length-1, scene: true, returning: false };
 return { path: trip.back, pos: (trip.back.length-1)*(phase-trip.leave)/(trip.home-trip.leave), scene: false, returning: true };
}
