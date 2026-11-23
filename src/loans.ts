// Pure, deterministic loans and austerity state machine (#112 step 2).
// No DOM, no worker imports. POJO data only (100% structuredClone-safe).
import { zh } from './i18n';
import { SERVICE_KINDS, type ServiceKind } from './core';
import type { SimState } from './sim';

export type LoanTier = 'small' | 'medium' | 'large';

export type LoanTierSpec = {
  readonly id: LoanTier;
  readonly label: string;
  readonly principal: number;
  readonly months: number;
  readonly monthlyRate: number;
};

export const LOAN_TIERS: Record<LoanTier, LoanTierSpec> = {
  small:  { id: 'small',  label: zh('小额贷款'), principal: 5_000,  months: 12, monthlyRate: 0.005 },
  medium: { id: 'medium', label: zh('中额贷款'), principal: 15_000, months: 24, monthlyRate: 0.008 },
  large:  { id: 'large',  label: zh('大额贷款'), principal: 40_000, months: 36, monthlyRate: 0.012 },
};

export const LOAN_TIER_ORDER: readonly LoanTier[] = ['small', 'medium', 'large'];
export const MAX_ACTIVE_LOANS = 3;
export const AUSTERITY_MONTHS = 3;

export type ActiveLoan = {
  id: number;
  tier: LoanTier;
  remaining: number;   // integer > 0
  monthsLeft: number;  // integer 1..spec.months
  borrowedDay: number; // integer >= 0
};

export type AusterityState = {
  active: boolean;
  deficitMonths: number; // consecutive negative month-ends (0 when money >= 0 or free)
};

export const noAusterity = (): AusterityState => ({ active: false, deficitMonths: 0 });

/**
 * 12-month credit limit based on average tax income from the last 3 settled months.
 * Minimum limit is LOAN_TIERS.small.principal (¥5,000) so a new city can always take 1 small loan.
 */
export function creditLimit(s: Pick<SimState, 'history'>): number {
  const recent = s.history.slice(-3);
  if (!recent.length) return LOAN_TIERS.small.principal;
  let sum = 0;
  for (const pt of recent) {
    sum += pt.detail
      ? pt.detail.taxR + pt.detail.taxC + pt.detail.taxI
      : Math.max(0, pt.income);
  }
  const avgTax = sum / recent.length;
  return Math.max(LOAN_TIERS.small.principal, Math.round(avgTax * 12));
}

export function outstandingPrincipal(loans: readonly ActiveLoan[]): number {
  return loans.reduce((acc, l) => acc + l.remaining, 0);
}

export function borrowRefusal(
  sim: Pick<SimState, 'free' | 'austerity' | 'loans' | 'history'>,
  tier: LoanTier,
): string {
  if (sim.free) return zh('自由建造模式资金不限，不需要贷款。');
  if (sim.austerity.active) return zh('紧缩状态下，信用金库暂停发放新贷款。');
  if (sim.loans.length >= MAX_ACTIVE_LOANS) return zh('最多同时背负 3 笔贷款。先还清一笔再借。');
  const spec = LOAN_TIERS[tier];
  if (!spec) return zh('无效的贷款档位。');
  const limit = creditLimit(sim);
  if (outstandingPrincipal(sim.loans) + spec.principal > limit) {
    return zh('超出授信额度：当前总待还本金已接近近 3 个月平均税收的 12 倍上限。');
  }
  return '';
}

export function borrowCheck(
  sim: Pick<SimState, 'free' | 'austerity' | 'loans' | 'history'>,
  tier: LoanTier,
): { ok: boolean; reason: string; limit: number; used: number; available: number } {
  const limit = creditLimit(sim);
  const used = outstandingPrincipal(sim.loans);
  const available = Math.max(0, limit - used);
  const reason = borrowRefusal(sim, tier);
  return { ok: !reason, reason, limit, used, available };
}

export function installmentFor(loan: ActiveLoan): { principal: number; interest: number } {
  const spec = LOAN_TIERS[loan.tier];
  const principal = loan.monthsLeft <= 1
    ? loan.remaining
    : Math.min(loan.remaining, Math.floor(spec.principal / spec.months));
  const interest = Math.round(loan.remaining * spec.monthlyRate);
  return { principal, interest };
}

export function settleLoansMonthEnd(loans: readonly ActiveLoan[]): {
  remaining: ActiveLoan[];
  principalPaid: number;
  interestPaid: number;
} {
  if (!loans.length) return { remaining: [], principalPaid: 0, interestPaid: 0 };
  let principalPaid = 0;
  let interestPaid = 0;
  const remaining: ActiveLoan[] = [];
  for (const l of loans) {
    const inst = installmentFor(l);
    principalPaid += inst.principal;
    interestPaid += inst.interest;
    const nextRemaining = l.remaining - inst.principal;
    const nextMonths = l.monthsLeft - 1;
    if (nextRemaining > 0 && nextMonths > 0) {
      remaining.push({
        id: l.id,
        tier: l.tier,
        remaining: nextRemaining,
        monthsLeft: nextMonths,
        borrowedDay: l.borrowedDay,
      });
    }
  }
  return { remaining, principalPaid, interestPaid };
}

export function stepAusterity(
  cur: AusterityState,
  monthEndMoney: number,
  free: number,
): { next: AusterityState; justEntered: boolean; justCleared: boolean } {
  if (free) return { next: noAusterity(), justEntered: false, justCleared: cur.active };
  if (monthEndMoney < 0) {
    const deficitMonths = cur.deficitMonths + 1;
    const active = cur.active || deficitMonths >= AUSTERITY_MONTHS;
    const justEntered = !cur.active && active;
    return { next: { active, deficitMonths }, justEntered, justCleared: false };
  }
  return { next: noAusterity(), justEntered: false, justCleared: cur.active };
}

export function clampAusterityBudgets(sim: Pick<SimState, 'budget' | 'budgets'>): void {
  sim.budget = Math.min(1, sim.budget);
  for (const k of SERVICE_KINDS) {
    sim.budgets[k] = Math.min(1, sim.budgets[k]);
  }
}

export const CONSTRUCTION_EDITS: ReadonlySet<string> = new Set([
  'road', 'zone', 'tree', 'service', 'stop', 'lane', 'track', 'tunnel', 'expand',
]);

export function isConstructionEdit(t: string): boolean {
  return CONSTRUCTION_EDITS.has(t);
}

export function austerityBuildRefusal(sim: Pick<SimState, 'austerity' | 'free'>): string {
  return !sim.free && sim.austerity.active
    ? zh('紧缩状态下暂停新建，可拆除、调整税率或将预算控制在 100% 以内。')
    : '';
}

export function canUndoBorrow(
  sim: Pick<SimState, 'loans' | 'free' | 'austerity' | 'money'>,
  u: { id: number; tier?: LoanTier; principal: number },
): { ok: true; loan: ActiveLoan } | { ok: false; reason: string } {
  const loan = sim.loans.find(l => l.id === u.id);
  if (!loan) return { ok: false, reason: zh('无法撤销借款：找不到这笔贷款，可能已经结清。') };
  const spec = LOAN_TIERS[loan.tier];
  if (loan.monthsLeft !== spec.months || loan.remaining !== u.principal) {
    return { ok: false, reason: zh('无法撤销借款：这笔贷款已经开始月末还款。') };
  }
  if (!sim.free && sim.austerity.active) {
    return { ok: false, reason: zh('无法撤销借款：紧缩状态下无法撤销借款。') };
  }
  if (sim.money < u.principal) {
    return { ok: false, reason: zh('无法撤销借款：账上资金已不足退还本金。') };
  }
  return { ok: true, loan };
}
