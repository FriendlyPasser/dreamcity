import { jobsOf, ZONE_OF, type Building, type City } from './core';
import { buildingAccess, roadAccess, type Traffic } from './traffic';
import { Seats, type BusLine, type TransitPlan } from './transit';

export function emptyLine(plan: TransitPlan, riders: readonly number[], id: number) {
 const k = plan.lines.findIndex(l => l.id === id);
 return k >= 0 && plan.lines[k].ok && riders[k] === 0 ? k : -1;
}

export function inspectLine(city: City, plan: TransitPlan, k: number, traffic: Traffic, reach: number, utility: Float32Array, day: number, route?: BusLine) {
 const line = plan.lines[k], access = roadAccess(city, reach);
 const stops = line.stops.map(id => ({ id, workers: 0, jobs: 0 }));
 const buildings: { b: Building; home: boolean; work: boolean }[] = [];
 let workers = 0, jobs = 0, unserved = 0;
 for (const b of city.buildings.values()) {
  if (!ZONE_OF[b.kind]) continue;
  const near = line.near.get(buildingAccess(city, b, access));
  if (!near) continue;
  if (utility[b.y*city.size+b.x] === 0) unserved++;
  const home = traffic.employment.homes.get(b.id);
  const reachableWorkers = home ? home.workers-home.internal : 0;
  const reachableJobs = traffic.employment.filled.has(b.id) ? jobsOf(b) : 0;
  if (!reachableWorkers && !reachableJobs) continue;
  const stop = stops[near[0]];
  stop.workers += reachableWorkers; stop.jobs += reachableJobs;
  workers += reachableWorkers; jobs += reachableJobs;
  buildings.push({ b, home: reachableWorkers > 0, work: reachableJobs > 0 });
 }
 // Actual assigned road commutes, not all possible pairs of buildings. No walk-only commute time is modeled.
 let example: { from: number; to: number; minutes: number; direct: number; transit: boolean; n: number } | null = null;
 let seats: Seats | undefined;
 for (const trip of traffic.trips) {
  const a = line.near.get(trip.from), b = line.near.get(trip.to);
  if (!a || !b || a[0] === b[0] || trip.minutes === undefined || (example && example.n >= trip.n)) continue;
  seats ??= new Seats(plan, traffic.cost, city.roads, undefined, false);
  const direct = seats.directMinutes(k, a, b), alt = seats.trip(trip.from, trip.to);
  const transit = !!alt && alt.line !== k && alt.next !== k && Math.ceil(alt.minutes) < Math.ceil(trip.minutes);
  const minutes = transit ? alt.minutes : trip.minutes;
  if (Math.ceil(minutes) < Math.ceil(direct)) example = { from: a[0]+1, to: b[0]+1, minutes: Math.ceil(minutes), direct: Math.ceil(direct), transit, n: trip.n };
 }
 const editedToday = route?.stopEditDay === day && line.stops.length === route.stops.length && line.stops.every((id, i) => id === route.stops[i]);
 return { line, stops, buildings, example, workers, jobs, unserved, editedToday };
}
