export const APPEAR_MS = 420;

export function appearanceScale(elapsed: number) {
 const t = Math.max(0, Math.min(1, elapsed / APPEAR_MS));
 return .82 + .18 * (1 - (1-t)**3);
}

export function recordAppearances(
 previous: ReadonlyMap<number, unknown>, next: readonly { id: number }[],
 born: Map<number, number>, now: number, advancing: boolean, reduced: boolean,
) {
 const ids = new Set(next.map(b => b.id));
 for (const id of born.keys()) if (!ids.has(id)) born.delete(id);
 if (!advancing || reduced) return;
 for (const b of next) if (!previous.has(b.id)) born.set(b.id, now);
}
