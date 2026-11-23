import { jobsOf, type Building, type City } from './core';
import { buildingAccess, roadAccess, type Traffic } from './traffic';
import { Seats, type TransitPlan } from './transit';

export function emptyLine(plan: TransitPlan, riders: readonly number[], id: number) {
 const k = plan.lines.findIndex(l => l.id === id);
 return k >= 0 && plan.lines[k].ok && riders[k] === 0 ? k : -1;
}

export function inspectLine(city: City, plan: TransitPlan, k: number, traffic: Traffic, reach: number) {
 const line = plan.lines[k], access = roadAccess(city, reach);
 const stops = line.stops.map(id => ({ id, workers: 0, jobs: 0 }));
 const buildings: { b: Building; home: boolean; work: boolean }[] = [];
 for (const b of city.buildings.values()) {
  const home = traffic.employment.homes.get(b.id);
  const workers = home ? home.workers-home.internal : 0;
  const jobs = traffic.employment.filled.has(b.id) ? jobsOf(b) : 0;
  if (!workers && !jobs) continue;
  const near = line.near.get(buildingAccess(city, b, access));
  if (!near) continue;
  const stop = stops[near[0]];
  stop.workers += workers; stop.jobs += jobs;
  buildings.push({ b, home: workers > 0, work: jobs > 0 });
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
 return { line, stops, buildings, example };
}
