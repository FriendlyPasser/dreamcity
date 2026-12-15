export function driveFleetLeg(path: readonly number[], from: number, budget: number, edgeCost: (from: number, to: number) => number, epsilon = 0) {
 let pos = from;
 while (pos < path.length-1 && budget > epsilon) {
  const i = Math.floor(pos), cost = edgeCost(path[i], path[i+1]);
  if (!Number.isFinite(cost)) return { pos, left: 0 };
  const toNext = (i+1-pos)*cost;
  if (budget < toNext) return { pos: pos+budget/cost, left: 0 };
  pos = i+1;
  budget -= toNext;
 }
 return { pos, left: budget };
}

export class FleetPool {
 private readonly ready = new Map<number, number[]>();

 get size() { return this.ready.size; }

 add(home: number, vehicles: number) {
  this.ready.set(home, Array<number>(vehicles).fill(0));
 }

 homes() { return this.ready.keys(); }

 next(home: number) {
  const slots = this.ready.get(home);
  if (!slots?.length) return;
  let slot = 0;
  for (let i = 1; i < slots.length; i++) if (slots[i] < slots[slot]) slot = i;
  return { slot, minute: slots[slot] };
 }

 reserve(home: number, slot: number, until: number) {
  this.ready.get(home)![slot] = until;
 }

 occupy(home: number) {
  const next = this.next(home);
  if (!next || next.minute !== 0) return false;
  this.reserve(home, next.slot, Infinity);
  return true;
 }
}
