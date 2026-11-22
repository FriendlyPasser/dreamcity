import type { SimState } from './sim';

export const INSTALLMENT_THRESHOLD = 2600;
export const INSTALLMENT_MONTHS = 12;
export const INSTALLMENT_MARKUP = .08;
export const RESERVE_THRESHOLD = 30000;
export const RESERVE_RATE = .002;
export const RESERVE_MONTHLY_CAP = 200;

export type InstallmentPlan = { id: number; label: string; total: number; remaining: number; monthsLeft: number };
export const canInstall = (s: Pick<SimState, 'free'>, cost: number) => !s.free && cost >= INSTALLMENT_THRESHOLD;
export const installmentTotal = (cost: number) => Math.round(cost * (1 + INSTALLMENT_MARKUP));
export const installmentPart = (p: Pick<InstallmentPlan, 'remaining' | 'monthsLeft'>) => Math.ceil(p.remaining / p.monthsLeft);
export const reserveInterest = (money: number, free = 0) => free ? 0 : Math.min(RESERVE_MONTHLY_CAP, Math.floor(Math.max(0, money - RESERVE_THRESHOLD) * RESERVE_RATE));
export function addInstallment(s: SimState, label: string, cost: number) {
 const total = installmentTotal(cost);
 s.installments = [...s.installments, { id: s.nextInstallmentId++, label, total, remaining: total, monthsLeft: INSTALLMENT_MONTHS }];
}
export function settleInstallments(plans: readonly InstallmentPlan[]) {
 let paid = 0;
 const remaining = plans.flatMap(p => {
  const part = installmentPart(p); paid += part;
  return p.monthsLeft > 1 && p.remaining > part ? [{ ...p, remaining: p.remaining - part, monthsLeft: p.monthsLeft - 1 }] : [];
 });
 return { paid, remaining };
}
