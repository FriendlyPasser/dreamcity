import type { City } from './core';
import { FleetPool } from './fleet';
import { INCIDENT, stationService, type IncidentDispatch, type IncidentKind } from './incidents';
import { motorRoad } from './roads';
import { buildingAccess, findPath, MINUTES_PER_TILE } from './traffic';

export type EmergencyTrip = {
 kind: IncidentKind; building: number; station: number; slot: number;
 path: number[]; back: number[]; depart: number; arrive: number; leave: number; home: number;
};

const SCENE_MINUTES = 8, DAY_MINUTES = 1440;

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
 const minutes = (path: readonly number[]) => {
  let m = 0;
  for (let i = 1; i < path.length; i++) m += (cost[path[i]] || 1)*MINUTES_PER_TILE;
  return m;
 };
 const dispatch: IncidentDispatch = (kind, b, estimated) => {
  if (estimated === null) return null;
  if (!loaded) {
   loaded = true;
   for (const station of city.buildings.values()) {
    const k = stationService(station.kind);
    if (!k || station.damagedDays) continue;
    const vehicles = emergencyVehicles(station.kind, budget(k), staff(station.id)), road = buildingAccess(city, station, access);
    if (!vehicles || road < 0) continue;
    stations.push({ id: station.id, road, kind: k });
    pool.add(station.id, vehicles);
   }
  }
  const to = buildingAccess(city, b, access);
  if (to < 0) return null;
  let best: { station: number; slot: number; path: number[]; depart: number; arrive: number; ready: number } | undefined;
  for (const station of stations) {
   if (station.kind !== kind || comp[station.road] !== comp[to]) continue;
   const { slot, minute } = pool.next(station.id)!;
   if (best && (best.ready === 0 && minute > 0 || (minute === 0) === (best.ready === 0) && minute+INCIDENT.dispatchMinutes >= best.arrive)) continue;
   const path = findPath(city, cost, station.road, to, motorRoad, .8);
   if (!path) continue;
   const depart = minute+INCIDENT.dispatchMinutes, arrive = depart+minutes(path);
   if (!best || (minute === 0 && best.ready > 0) || arrive < best.arrive) best = { station: station.id, slot, path, depart, arrive, ready: minute };
  }
  if (!best || best.arrive >= DAY_MINUTES) return null;
  const back = findPath(city, cost, to, best.path[0], motorRoad, .8)!;
  const leave = best.arrive+SCENE_MINUTES, home = leave+minutes(back);
  pool.reserve(best.station, best.slot, home);
  const { station, slot, path, depart, arrive } = best;
  trips.push({ kind, building: b.id, station, slot, path, back, depart, arrive, leave, home });
  return arrive;
 };
 return { dispatch, trips };
}

export function replayEmergencyTrips(trips: readonly EmergencyTrip[], day: number): EmergencyTrip[] {
 const groups = new Map<string, EmergencyTrip[]>();
 for (const trip of trips) {
  const key = `${trip.station}:${trip.slot}`, group = groups.get(key);
  if (group) group.push(trip);
  else groups.set(key, [trip]);
 }
 const out: EmergencyTrip[] = [];
 for (const group of groups.values()) {
  const first = group[0], max = group.at(-1)!.home-first.depart;
  const scale = Math.min(.7/max, .2/SCENE_MINUTES);
  const phase = ((Math.imul(day+1, 1337) ^ Math.imul(first.building, 2654435761)) >>> 0)/2**32;
  const start = .05+phase*(.9-max*scale);
  const at = (m: number) => start+(m-first.depart)*scale;
  for (const trip of group) out.push({ ...trip, depart: at(trip.depart), arrive: at(trip.arrive), leave: at(trip.leave), home: at(trip.home) });
 }
 return out;
}

export function emergencyPosition(trip: EmergencyTrip, phase: number) {
 if (phase < trip.depart || phase > trip.home) return;
 if (phase < trip.arrive) return { path: trip.path, pos: (trip.path.length-1)*(phase-trip.depart)/(trip.arrive-trip.depart), scene: false, returning: false };
 if (phase <= trip.leave) return { path: trip.path, pos: trip.path.length-1, scene: true, returning: false };
 return { path: trip.back, pos: (trip.back.length-1)*(phase-trip.leave)/(trip.home-trip.leave), scene: false, returning: true };
}
