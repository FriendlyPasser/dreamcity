import { zh } from './i18n';
import type { Zone } from './core';

export const FARE = {
 free: { label: zh('免费'), multiplier: 0, ridership: 1.45 },
 half: { label: zh('半价'), multiplier: .5, ridership: 1.2 },
 full: { label: zh('原价'), multiplier: 1, ridership: 1 },
 raised: { label: zh('加价'), multiplier: 1.5, ridership: .8 },
} as const;
export const FESTIVAL_FUND = {
 none: { label: zh('不拨'), daily: 0, lift: 0 },
 low: { label: zh('少量'), daily: 2, lift: .18 },
 high: { label: zh('充足'), daily: 5, lift: .4 },
} as const;
export const GRANTS = { none: { label: zh('无'), rate: 0 }, low: { label: zh('低'), rate: 1 }, high: { label: zh('高'), rate: 2 } } as const;
export const INDUSTRY_GRANTS = { works: zh('工坊'), tech: zh('科技园'), farm: zh('农田'), forest: zh('林场'), shops: zh('商业') } as const;
export type IndustryGrant = keyof typeof INDUSTRY_GRANTS;
export const industryGrantOf = (z: Zone): IndustryGrant | undefined =>
 z === 3 ? 'works' : z === 7 ? 'tech' : z === 8 ? 'farm' : z === 9 ? 'forest' : z === 2 || z === 6 ? 'shops' : undefined;
export const FUNDING_LABELS = { fare: zh('公交票价'), festival: zh('节日经费'), ...INDUSTRY_GRANTS, childcare: zh('育儿补贴') } as const;
export type Funding = { fare: keyof typeof FARE; festival: keyof typeof FESTIVAL_FUND; childcare: keyof typeof GRANTS } & Record<IndustryGrant, keyof typeof GRANTS>;
export type FundingKey = keyof Funding;
export const FUNDING_KEYS = Object.keys(FUNDING_LABELS) as FundingKey[];
export const newFunding = (): Funding => ({ fare: 'full', festival: 'none', works: 'none', tech: 'none', farm: 'none', forest: 'none', shops: 'none', childcare: 'none' });
export const fundingOptions = (key: FundingKey) => key === 'fare' ? FARE : key === 'festival' ? FESTIVAL_FUND : GRANTS;
export const isFundingChoice = (key: unknown, tier: unknown): boolean =>
 typeof key === 'string' && Object.hasOwn(FUNDING_LABELS, key) && typeof tier === 'string' && Object.hasOwn(fundingOptions(key as FundingKey), tier);
export const fundingOf = (s: { funding?: Funding; austerity?: { active: boolean } }): Funding =>
 !s.austerity?.active && s.funding ? s.funding : newFunding();

export type FundingSpend = Record<FundingKey, number>;
export const noFundingSpend = (): FundingSpend => ({ fare: 0, festival: 0, works: 0, tech: 0, farm: 0, forest: 0, shops: 0, childcare: 0 });
export const totalFunding = (spend?: FundingSpend) => spend ? FUNDING_KEYS.reduce((sum, key) => sum + spend[key], 0) : 0;
export const fundingExpenseLabel = (key: FundingKey) =>
 Object.hasOwn(INDUSTRY_GRANTS, key) ? zh`${FUNDING_LABELS[key]}补贴` : key === 'fare' ? zh('公交票价补贴') : FUNDING_LABELS[key];

export const busFares = (riders: number, busRiders: number, fare: Funding['fare'], baseFare: number) => {
 const delta = (FARE[fare].multiplier - 1)*busRiders*baseFare;
 return { income: Math.round(riders*baseFare + delta), subsidy: Math.round(Math.max(0, -delta)) };
};
export const childcarePay = (children: number, tier: Funding['childcare']) => children*.025*GRANTS[tier].rate;
export const birthFactor = (tier: Funding['childcare']) => 1+.2*GRANTS[tier].rate;
export const industryPay = (jobs: number, tax: number, normalTax: number, tier: Funding[IndustryGrant]) =>
 Math.min(jobs*.012*GRANTS[tier].rate, tax, normalTax);
export const fundedFestivalLive = (live: number, tier: Funding['festival']) => live+(1-live)*FESTIVAL_FUND[tier].lift;

export function monthFunding(book: FundingSpend, fareSubsidy: number): FundingSpend {
 return {
  fare: fareSubsidy, festival: Math.round(book.festival), childcare: Math.round(book.childcare),
  works: Math.floor(book.works), tech: Math.floor(book.tech), farm: Math.floor(book.farm),
  forest: Math.floor(book.forest), shops: Math.floor(book.shops),
 };
}
