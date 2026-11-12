// Food and the supply chain (#53 part two): farms grow crops, workshops turn them into food, shops sell it, residents eat it.
// Since #103 step 1 it is one instance of the commodity framework in goods.ts; this file holds its numbers and words, and the
// food-named helpers the rest of the game calls.
import { chainBalance, chainGaps, chainRole, chainTrade, noChain, type ChainBalance, type ChainGroup, type ChainStats, type Commodity } from './goods';
import type { City, Building } from './core';
// perPerson: food a resident eats a day. farmPerTile: crops a fully staffed farm tile grows a day (a 2×2 farm feeds ~120).
// millPerJob: crops a workshop job turns into food a day (a 2×2 one-floor workshop ≈ 3.3 farms). shopPerJob: food a shop job
// sells a day (a 2×2 one-floor shop serves ~120). Calibrated against jobs, not the issue's first guess (a farm feeding 30–40):
// at that rate feeding 100 residents took ~78 farm and workshop jobs from their ~55 workers. Now it takes ~20, about three
// quarters of the industrial share the demand model expects (DEMAND.industry), so a fed city still has room for tech parks.
// Prices are money per unit; buying crops to export the food leaves workshops a thin margin (about their own tax), local
// farms make self-sufficiency pay, and imported food costs double what exported food earns. hunger: mood lost by a home that gets no food at all. gap / floor: demand weights.
export const FOOD = {
 perPerson: 1, farmPerTile: 30, millPerJob: 10, shopPerJob: 10,
 importPrice: .02, importCrop: .008, exportFood: .01, exportCrop: .004, hunger: .25, gap: .6, floor: 40,
} as const;
// The food chain as a commodity: crops on farmland (zone 8), processed in workshops (zone 3).
export const FOOD_CHAIN: Commodity = {
 id: 'food', perPerson: FOOD.perPerson,
 raw: { zone: 8, perTile: FOOD.farmPerTile }, proc: { zone: 3, perJob: FOOD.millPerJob }, retailPerJob: FOOD.shopPerJob,
 price: { goodIn: FOOD.importPrice, rawIn: FOOD.importCrop, goodOut: FOOD.exportFood, rawOut: FOOD.exportCrop },
 short: FOOD.hunger, gap: FOOD.gap, floor: FOOD.floor,
 words: { name: '食物', goods: '食品', raw: '作物', rawSite: '农田', rawZone: '农业区', procSite: '工坊', procZone: '工业区', unit: '份', out: '断粮', short: '吃不饱' },
};
export type FoodGroup = ChainGroup;
export type FoodStats = ChainStats;
export type FoodBalance = ChainBalance;
export const noFood = noChain;
export const foodRole = (b: Pick<Building, 'w' | 'd' | 'floors' | 'kind' | 'occ'>) => chainRole(FOOD_CHAIN, b);
export const foodBalance = (city: City, comp: Int32Array, access: Int32Array, gate: (road: number) => boolean, canImport: boolean) => chainBalance(FOOD_CHAIN, city, comp, access, gate, canImport);
export const tradeMoney = (s: Pick<FoodStats, 'cropsIn' | 'imported' | 'exported' | 'cropsOut'>) => chainTrade(FOOD_CHAIN, s);
export const foodGaps = (s: Pick<FoodStats, 'need' | 'crops' | 'mill' | 'retail'>) => chainGaps(FOOD_CHAIN, s);
