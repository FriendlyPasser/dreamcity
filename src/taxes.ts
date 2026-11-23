// Finer tax rates (#112 step 3). The residential and industrial sliders are masters; each may carry sub-rates: industry by
// kind (工坊, 科技园, 农田, 林场) and residents by wealth tier (拮据, 小康, 宽裕). A missing group follows its master, so old saves
// and cities that never adjust a sub-rate behave exactly as before. Moving a master moves every sub-rate by the same amount.
import { zh } from './i18n';
import type { WealthTier, Zone } from './core';

export const TAX_MAX = 20;
export const IND_TAX = { works: zh('工坊'), tech: zh('科技园'), farm: zh('农田'), forest: zh('林场') } as const;
export type IndTaxKey = keyof typeof IND_TAX;
export const IND_TAX_KEYS = Object.keys(IND_TAX) as IndTaxKey[];
export const RES_TAX = { poor: zh('拮据'), mid: zh('小康'), rich: zh('宽裕') } as const satisfies Record<WealthTier, string>;
export const RES_TAX_KEYS = Object.keys(RES_TAX) as WealthTier[];
export type Taxes = { r: number; c: number; i: number; ind?: Record<IndTaxKey, number>; res?: Record<WealthTier, number> };

export const indTaxKeyOf = (z: Zone): IndTaxKey | undefined => z === 3 ? 'works' : z === 7 ? 'tech' : z === 8 ? 'farm' : z === 9 ? 'forest' : undefined;
export const indRate = (t: Taxes, key: IndTaxKey) => t.ind?.[key] ?? t.i;
export const resRate = (t: Pick<Taxes, 'r' | 'res'>, tier: WealthTier) => t.res?.[tier] ?? t.r;
// The rate a business of zone z pays: shops and mixed-use the commercial rate, industry its kind's rate.
export const bizRate = (t: Taxes, z: Zone) => { const k = indTaxKeyOf(z); return k ? indRate(t, k) : z === 2 || z === 6 ? t.c : t.i; };

const clampRate = (v: number) => Math.max(0, Math.min(TAX_MAX, Math.round(v)));
const shift = <K extends string>(g: Record<K, number> | undefined, d: number) =>
 g && Object.fromEntries(Object.entries<number>(g).map(([k, v]) => [k, clampRate(v+d)])) as Record<K, number>;
// Drop a group whose every sub-rate equals its master: it then follows the master again.
const tidy = (t: Taxes): Taxes => {
 const out: Taxes = { ...t };
 if (out.ind && IND_TAX_KEYS.every(k => out.ind![k] === out.i)) delete out.ind;
 if (out.res && RES_TAX_KEYS.every(k => out.res![k] === out.r)) delete out.res;
 return out;
};
export function setMaster(t: Taxes, k: 'r' | 'c' | 'i', v: number): Taxes {
 const d = v-t[k];
 return tidy({ ...t, [k]: v, ...(k === 'i' && t.ind ? { ind: shift(t.ind, d) } : {}), ...(k === 'r' && t.res ? { res: shift(t.res, d) } : {}) });
}
export function setIndRate(t: Taxes, key: IndTaxKey, v: number): Taxes {
 const ind = t.ind ? { ...t.ind } : Object.fromEntries(IND_TAX_KEYS.map(k => [k, t.i])) as Record<IndTaxKey, number>;
 ind[key] = v;
 return tidy({ ...t, ind });
}
export function setResRate(t: Taxes, tier: WealthTier, v: number): Taxes {
 const res = t.res ? { ...t.res } : Object.fromEntries(RES_TAX_KEYS.map(k => [k, t.r])) as Record<WealthTier, number>;
 res[tier] = v;
 return tidy({ ...t, res });
}
// Weighted by who pays: residents by tier. With no group it is the master itself; with nobody yet, the 小康 rate.
export function blendedRes(t: Taxes, pop?: Partial<Record<WealthTier, number>>) {
 if (!t.res) return t.r;
 let w = 0, sum = 0; for (const k of RES_TAX_KEYS) { const p = pop?.[k] ?? 0; w += p; sum += p*t.res[k]; }
 return w > 0 ? sum/w : resRate(t, 'mid');
}
export const isTaxRate = (v: unknown) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 100;
// A taxes object from an edit or a save: three masters and optional complete sub-rate groups.
export function isTaxes(t: unknown): t is Taxes {
 if (typeof t !== 'object' || t === null) return false;
 const o = t as Record<string, unknown>, group = (g: unknown, keys: readonly string[]) =>
  g === undefined || (typeof g === 'object' && g !== null && keys.every(k => isTaxRate((g as Record<string, unknown>)[k])));
 return (['r', 'c', 'i'] as const).every(k => typeof o[k] === 'number' && Number.isFinite(o[k]) && (o[k] as number) >= 0 && (o[k] as number) <= 100)
  && group(o.ind, IND_TAX_KEYS) && group(o.res, RES_TAX_KEYS);
}
export const cloneTaxes = (t: Taxes): Taxes => ({ r: t.r, c: t.c, i: t.i, ...(t.ind ? { ind: { ...t.ind } } : {}), ...(t.res ? { res: { ...t.res } } : {}) });
