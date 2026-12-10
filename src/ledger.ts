// Understandable ledger breakdown, month-to-date tracking, 3-month cash forecast and largest-change summary (#112 step 1).
// Pure module (no DOM): all displayed figures reconcile identically to SimState.ledger / MonthPoint and census(city).
import { zh, LOCALE, paren } from './i18n';
import { WASTE_KINDS, WASTE, isWaste } from './garbage';
import { SERVICE_KINDS, yuan, type City, type ServiceKind } from './core';
import { LARGE, largeOf } from './large';
import { FREIGHT_SITES, isFreight } from './freight';
import { PASSENGER_SITES } from './tourism';
import { ROAD_LEVELS, ROAD_ORDER, isLevel, roadSpec, type RoadLevel } from './roads';
import { monthOf } from './seasons';
import {
 apportion,
 analyze,
 census,
 serviceBudget,
 SERVICES,
 SVC_NAME,
 transitUpkeep,
 type AnalysisView,
 type MonthBreakdown,
 type SimState,
} from './sim';
import { MODES, planTransit, TUNNEL, TRACK, TRANSIT, projectedTransitFares } from './transit';
import { IND_TAX, IND_TAX_KEYS, RES_TAX, RES_TAX_KEYS } from './taxes';
import { residentialTaxRate } from './wages';
import { LOAN_TIERS, installmentFor, settleLoansMonthEnd } from './loans';
import { reserveInterest, settleInstallments } from './installments';
import { FESTIVAL_FUND, FUNDING_KEYS, fundingExpenseLabel, fundingOf, monthFunding, totalFunding, type FundingSpend } from './funding';

export type LedgerItem = { label: string; meta: string; amount: number };
export type LedgerRow = {
 id: string;
 kind: 'income' | 'expense';
 label: string;
 amount: number;
 spark: number[];
 items: LedgerItem[];
};
export type MonthToDate = {
 elapsedDays: number;
 totalDays: number;
 incomeSoFar: number;
 upkeepSoFar: number;
 netSoFar: number;
 projectedIncome: number;
 projectedUpkeep: number;
 projectedNet: number;
 projectedEndMoney: number | null;
};
export type CashForecast = {
 basedOnMonths: number;
 avgNet: number | null;
 projectedMoney6m: number | null;
 alreadyOut: boolean;
 depletionMonths: number | null;
 depletionMonthLabel: string;
 free: boolean;
};
export type LedgerReport = {
 settled: boolean;
 monthLabel: string;
 recurringIncome: number;
 rewardsIncome: number;
 totalIncome: number;
 totalExpense: number;
 net: number;
 incomeRows: LedgerRow[];
 expenseRows: LedgerRow[];
 mtd: MonthToDate;
 forecast: CashForecast;
 changeNote: string;
};

type CityCounts = {
 roads: Record<RoadLevel, number>;
 roadRaw: [number, number, number, number];
 smallSvc: Record<ServiceKind, number>;
 largeSvc: Record<ServiceKind, number>;
 depots: number;
 docks: number;
 stations: number; piers: number; airports: number;
};

function countCityItems(city: City): CityCounts {
 const roads: Record<RoadLevel, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
 const roadRaw: CityCounts['roadRaw'] = [0, 0, 0, 0];
 for (const r of city.roads) {
  if (!r) continue;
  const lvl: RoadLevel = isLevel(r) ? r : 1;
  roads[lvl]++;
  roadRaw[lvl - 1] += roadSpec(lvl).upkeep;
 }
 const smallSvc: Record<ServiceKind, number> = { garbage: 0, utility: 0, police: 0, fire: 0, school: 0, clinic: 0, park: 0 };
 const largeSvc: Record<ServiceKind, number> = { garbage: 0, utility: 0, police: 0, fire: 0, school: 0, clinic: 0, park: 0 };
 let depots = 0, docks = 0, stations = 0, piers = 0, airports = 0;
 for (const b of city.buildings.values()) {
  if (b.kind === 'station') stations++;
  else if (b.kind === 'pier') piers++;
  else if (b.kind === 'airport') airports++;
  else if (b.kind in smallSvc) smallSvc[b.kind as ServiceKind]++;
  else if (isFreight(b.kind)) { if (b.kind === 'depot') depots++; else docks++; }
  else {
   for (const k of SERVICE_KINDS) if (b.kind === largeOf(k)) { largeSvc[k]++; break; }
  }
 }
 return { roads, roadRaw, smallSvc, largeSvc, depots, docks, stations, piers, airports };
}

function emptyBreakdown(): MonthBreakdown {
 return {
  taxR: 0, taxC: 0, taxI: 0, fares: 0, rewards: 0,
  roads: 0, roadByLevel: [0, 0, 0],
  svc: { garbage: 0, utility: 0, police: 0, fire: 0, school: 0, clinic: 0, park: 0 },
  freight: 0, trees: 0, transit: 0,
  loanInterest: 0, loanRepay: 0,
 };
}

/** Synthesize a settled MonthBreakdown reconciled strictly to `s.ledger` when `history.at(-1)?.detail` is absent (pre-v28 save). */
function fallbackBreakdown(s: SimState, analysis: AnalysisView | null | undefined, c: ReturnType<typeof census>, counts: CityCounts): MonthBreakdown {
 const L = s.ledger;
 const taxR = Math.min(L.tax, L.taxR);
 const cWeight = analysis?.econ?.stats?.taxC ?? c.cJobs * s.taxes.c;
 const iWeight = analysis?.econ?.stats?.taxI ?? c.iJobs * s.taxes.i;
 const [taxC, taxI] = apportion(L.tax - taxR, [cWeight, iWeight]);
 const roadByLevel = apportion(L.roads, counts.roadRaw) as MonthBreakdown['roadByLevel'];
 const sameBudget = SERVICE_KINDS.every(k => serviceBudget(s, k) === s.budget);
 const svcWeights = [...SERVICE_KINDS.map(k => c.upkeepByService[k] * (sameBudget ? s.budget : serviceBudget(s, k))), c.freightUpkeep * s.budget];
 const svcAlloc = apportion(L.services, svcWeights);
 const svc = Object.fromEntries(SERVICE_KINDS.map((k, idx) => [k, svcAlloc[idx]])) as Record<ServiceKind, number>;
 return {
  taxR, taxC, taxI, fares: L.fares, rewards: 0,
  roads: L.roads, roadByLevel, svc, freight: svcAlloc[SERVICE_KINDS.length],
  trees: L.trees, transit: L.transit,
  loanInterest: L.loanInterest ?? 0, loanRepay: L.loanRepay ?? 0,
  installments: L.installments ?? 0, reserveInterest: L.reserveInterest ?? 0,
  funding: L.funding,
 };
}

/** 3-month average cash forecast: expected balance in 6 months and depletion countdown when negative net drains cash. */
export function cashForecast(s: Pick<SimState, 'history' | 'money' | 'day' | 'free'>): CashForecast {
 const recent = s.history.slice(-3);
 if (!recent.length) {
  return { basedOnMonths: 0, avgNet: null, projectedMoney6m: null, alreadyOut: false, depletionMonths: null, depletionMonthLabel: '', free: !!s.free };
 }
 const avgNet = recent.reduce((a, p) => a + (p.income - p.upkeep), 0) / recent.length;
 if (s.free) {
  return { basedOnMonths: recent.length, avgNet, projectedMoney6m: null, alreadyOut: false, depletionMonths: null, depletionMonthLabel: '', free: true };
 }
 const projectedMoney6m = Math.round(s.money + avgNet * 6);
 const alreadyOut = s.money <= 0;
 let depletionMonths: number | null = null;
 let depletionMonthLabel = '';
 if (!alreadyOut && avgNet < -1e-6) {
  const m = Math.ceil(s.money / (-avgNet));
  if (m >= 1 && m <= 6) {
   depletionMonths = m;
   const baseMonthDay = s.day - (s.day % 30);
   depletionMonthLabel = zh`${monthOf(baseMonthDay + m * 30 - 1) + 1} 月`;
  }
 }
 return { basedOnMonths: recent.length, avgNet, projectedMoney6m, alreadyOut, depletionMonths, depletionMonthLabel, free: false };
}

const fmt = (v: number) => Math.round(v).toLocaleString(LOCALE);

function buildChangeNote(s: SimState, curDetail: MonthBreakdown, projTax: { r: number; c: number; i: number; fares: number; roads: number; svc: Record<ServiceKind, number>; freight: number; transit: number; trees: number; loanInterest: number; loanRepay: number; installments: number; reserveInterest: number; funding: FundingSpend }, projRewards: number): string {
 const h = s.history;
 const compare = (labelPrev: string, labelCur: string, a: MonthBreakdown, b: MonthBreakdown): string => {
  const pairs: { name: string; prev: number; cur: number }[] = [
   { name: zh('住宅税'), prev: a.taxR, cur: b.taxR },
   { name: zh('商业税'), prev: a.taxC, cur: b.taxC },
   { name: zh('工业税'), prev: a.taxI, cur: b.taxI },
   { name: zh('公交车费'), prev: a.fares, cur: b.fares },
   { name: zh('奖励'), prev: a.rewards, cur: b.rewards },
   { name: zh('道路维护'), prev: a.roads, cur: b.roads },
   ...SERVICE_KINDS.map(k => ({ name: zh`${SVC_NAME[k]}支出`, prev: a.svc[k], cur: b.svc[k] })),
   { name: zh('货运支出'), prev: a.freight, cur: b.freight },
   { name: zh('公交运营'), prev: a.transit, cur: b.transit },
   { name: zh('绿化养护'), prev: a.trees, cur: b.trees },
   { name: zh('贷款利息'), prev: a.loanInterest, cur: b.loanInterest },
   { name: zh('贷款本金'), prev: a.loanRepay, cur: b.loanRepay },
   { name: zh('工程分期'), prev: a.installments ?? 0, cur: b.installments ?? 0 },
   { name: zh('储备金利息'), prev: a.reserveInterest ?? 0, cur: b.reserveInterest ?? 0 },
   ...FUNDING_KEYS.map(k => ({ name: fundingExpenseLabel(k), prev: a.funding?.[k] ?? 0, cur: b.funding?.[k] ?? 0 })),
  ];
  let best: { name: string; prev: number; cur: number; abs: number; diff: number } | null = null;
  for (const p of pairs) {
   const diff = p.cur - p.prev, abs = Math.abs(diff);
   if (abs > 0 && (!best || abs > best.abs)) best = { ...p, abs, diff };
  }
  if (!best) return zh`${labelCur}与${labelPrev}相比，各项收支基本持平。`;
  const verb = best.diff > 0 ? zh('增长') : zh('减少');
  const sign = best.diff > 0 ? `+${yuan(best.diff)}` : `−${yuan(-best.diff)}`;
  return zh`${labelCur}与${labelPrev}相比，变化最大的是「${best.name}」：${sign}（由 ${yuan(best.prev)} ${verb}至 ${yuan(best.cur)}）。`;
 };
 if (h.length >= 2) {
  const cur = h[h.length - 1], prev = h[h.length - 2];
  if (cur.detail && prev.detail) return compare(zh`${monthOf(prev.day - 1) + 1} 月`, zh`${monthOf(cur.day - 1) + 1} 月`, prev.detail, cur.detail);
  const dInc = cur.income - prev.income, dUp = cur.upkeep - prev.upkeep;
  if (Math.abs(dInc) === 0 && Math.abs(dUp) === 0) return zh('近两个月总收支基本持平。');
  return Math.abs(dInc) >= Math.abs(dUp)
   ? zh`上月与前月相比，变化最大的是「月总收入」：${dInc >= 0 ? '+' : '−'}${yuan(Math.abs(dInc))}。`
   : zh`上月与前月相比，变化最大的是「月总支出」：${dUp >= 0 ? '+' : '−'}${yuan(Math.abs(dUp))}。`;
 }
 if (h.length === 1 && s.book.days > 0 && h[0].detail) {
  const projectedDetail: MonthBreakdown = {
   taxR: projTax.r, taxC: projTax.c, taxI: projTax.i, fares: projTax.fares, rewards: projRewards,
   roads: projTax.roads, roadByLevel: [0, 0, 0], svc: projTax.svc, freight: projTax.freight,
   trees: projTax.trees, transit: projTax.transit,
   loanInterest: projTax.loanInterest, loanRepay: projTax.loanRepay,
   installments: projTax.installments, reserveInterest: projTax.reserveInterest,
   funding: projTax.funding,
  };
  return compare(zh`${monthOf(h[0].day - 1) + 1} 月`, zh('本月预计'), h[0].detail, projectedDetail);
 }
 void curDetail;
 return zh('满两个月后即可对照变化最大的一类收支。');
}

/** Build the complete categorized ledger report, month-to-date snapshot, 6-month forecast and change summary. */
export function ledgerReport(city: City, s: SimState, analysis?: AnalysisView | null): LedgerReport {
 const c = census(city, s, analysis?.transit.plan);
 const counts = countCityItems(city);
 const settled = s.day >= 30;
 const lastPt = s.history.at(-1);
 const monthLabel = settled ? zh`${monthOf((lastPt?.day ?? s.day) - 1) + 1} 月` : zh('首月进行中');
 const detail: MonthBreakdown = !settled
  ? emptyBreakdown()
  : lastPt?.detail && lastPt.income === s.lastIncome && lastPt.upkeep === s.lastUpkeep
   ? lastPt.detail
   : fallbackBreakdown(s, analysis, c, counts);

 const hist12 = s.history.slice(-12);
 const spark = (get: (d: MonthBreakdown) => number) =>
  hist12.map((p, idx) => p.detail ? get(p.detail) : (idx === hist12.length - 1 && settled ? get(detail) : 0));

 const incomeRows: LedgerRow[] = [
  {
   id: 'taxR', kind: 'income', label: zh('住宅税'), amount: detail.taxR, spark: spark(d => d.taxR),
   items: [
    { label: zh('居民收入按率征收'), meta: zh`${fmt(c.pop)} 人 · 当前税率 ${RES_TAX_KEYS.map(t => `${RES_TAX[t]} ${residentialTaxRate(s.taxes, t, c.pop).toLocaleString(LOCALE, { style: 'percent', maximumFractionDigits: 2 })}`).join(' / ')}`, amount: detail.taxR },
    ...(settled && s.ledger.wages > 0 ? [{ label: zh('居民工资总额（参考）'), meta: zh('上月实际发放'), amount: s.ledger.wages }] : []),
   ],
  },
  {
   id: 'taxC', kind: 'income', label: zh('商业税'), amount: detail.taxC-(detail.touristTax ?? 0), spark: spark(d => d.taxC-(d.touristTax ?? 0)),
   items: [{ label: zh('商店与商住混合商铺'), meta: zh`${fmt(c.cJobs)} 岗 · 税率 ${s.taxes.c}%`, amount: detail.taxC-(detail.touristTax ?? 0) }],
  },
  {
   id: 'touristTax', kind: 'income', label: zh('游客消费'), amount: detail.touristTax ?? 0, spark: spark(d => d.touristTax ?? 0),
   items: [{ label: zh('游客消费带来的商业税'), meta: zh`税率 ${s.taxes.c}%`, amount: detail.touristTax ?? 0 }],
  },
  {
   id: 'taxI', kind: 'income', label: zh('工业税'), amount: detail.taxI, spark: spark(d => d.taxI),
   items: [{ label: zh('工坊 / 科技园 / 农田 / 林场'), meta: zh`${fmt(c.iJobs)} 岗 · 税率 ${s.taxes.ind ? IND_TAX_KEYS.map(k => `${IND_TAX[k]} ${s.taxes.ind![k]}%`).join(' / ') : `${s.taxes.i}%`}`, amount: detail.taxI }],
  },
  {
   id: 'fares', kind: 'income', label: zh('公交车费'), amount: detail.fares, spark: spark(d => d.fares),
   items: [{ label: zh('乘客车票收入'), meta: zh('每天按当天的客流和票价计入'), amount: detail.fares }],
  },
  {
   id: 'rewards', kind: 'income', label: zh('奖励'), amount: detail.rewards, spark: spark(d => d.rewards),
   items: [{ label: zh('里程碑 / 目标 / 节日'), meta: detail.rewards > 0 ? zh('一次性奖励（不计入预测基数）') : zh('上月无额外奖励'), amount: detail.rewards }],
  },
 ];

 const sameBudget = SERVICE_KINDS.every(k => serviceBudget(s, k) === s.budget);
 const svcRows: LedgerRow[] = SERVICE_KINDS.map(kind => {
  const bgt = sameBudget ? s.budget : serviceBudget(s, kind);
  const bgtPct = Math.round(bgt * 100);
  const sm = counts.smallSvc[kind], lg = counts.largeSvc[kind];
  if (kind === 'garbage') {
   const facilities = [...city.buildings.values()].filter(b => isWaste(b.kind));
   const amounts = apportion(detail.svc[kind], WASTE_KINDS.map(k => facilities.filter(b => b.kind === k).length*WASTE[k].upkeep));
   return { id: kind, kind: 'expense', label: SVC_NAME[kind], amount: detail.svc[kind], spark: spark(d => d.svc[kind]), items: WASTE_KINDS.map((k, i) => ({ label: WASTE[k].label, meta: zh`${facilities.filter(b => b.kind === k).length} 座 · 预算 ${bgtPct}%`, amount: amounts[i] })) };
  }
  const lgKind = largeOf(kind);
  const smRaw = sm * SERVICES[kind].upkeep * bgt, lgRaw = lg * LARGE[lgKind].upkeep * bgt;
  const [smAmt, lgAmt] = apportion(detail.svc[kind], [smRaw, lgRaw]);
  const items: LedgerItem[] = [];
  if (sm > 0 || lg === 0) items.push({ label: SERVICES[kind].label, meta: zh`${sm} 座 × ¥${SERVICES[kind].upkeep}/月 · 预算 ${bgtPct}%`, amount: smAmt });
  if (lg > 0) items.push({ label: LARGE[lgKind].label, meta: zh`${lg} 座 × ¥${LARGE[lgKind].upkeep}/月 · 预算 ${bgtPct}%`, amount: lgAmt });
  return { id: kind, kind: 'expense', label: SVC_NAME[kind], amount: detail.svc[kind], spark: spark(d => d.svc[kind]), items };
 });

 const plan = analysis?.transit.plan ?? planTransit(city, s.lines, s.budget, s.lanes, s.tracks, s.tunnels);
 const [busStopAmt, tramStopAmt, trackAmt, busVehAmt, metroAmt] = apportion(detail.transit, [
  c.stops * TRANSIT.stopUpkeep,
  c.tramStops * MODES.tram.stopUpkeep,
  plan.tracks.length * TRACK.upkeep,
  plan.lines.reduce((a, l) => a + (l.ok ? (l.roster ?? l.buses) * l.mode.vehicleUpkeep : 0), 0),
  c.metroStops * MODES.metro.stopUpkeep + plan.tunnels.length * TUNNEL.upkeep,
 ]);
 const activeLines = plan.lines.filter(l => l.ok);
 const totalVehicles = activeLines.reduce((a, l) => a + l.buses, 0);

 const expenseRows: LedgerRow[] = [
  {
   id: 'roads', kind: 'expense', label: zh('道路'), amount: detail.roads, spark: spark(d => d.roads),
   items: ROAD_ORDER.filter(lvl => lvl !== 4 || counts.roads[4] || detail.roadByLevel[3]).map(lvl => ({
    label: ROAD_LEVELS[lvl].name,
    meta: zh`${counts.roads[lvl]} 格 × ¥${ROAD_LEVELS[lvl].upkeep}/月`,
    amount: detail.roadByLevel[lvl - 1] ?? 0,
   })),
  },
  ...svcRows,
 ];

 if (detail.freight > 0 || spark(d => d.freight).some(v => v > 0)) {
  const [depAmt, dockAmt, stationAmt, pierAmt, airportAmt] = apportion(detail.freight, [
   counts.depots * FREIGHT_SITES.depot.upkeep,
   counts.docks * FREIGHT_SITES.dock.upkeep,
   counts.stations * PASSENGER_SITES.station.upkeep,
   counts.piers * PASSENGER_SITES.pier.upkeep,
   counts.airports * PASSENGER_SITES.airport.upkeep,
  ]);
  expenseRows.push({
   id: 'freight', kind: 'expense', label: counts.stations || counts.piers || counts.airports ? zh('对外运输') : zh('货运'), amount: detail.freight, spark: spark(d => d.freight),
   items: [
    ...(counts.depots ? [{ label: FREIGHT_SITES.depot.label, meta: zh`${counts.depots} 座 × ¥${FREIGHT_SITES.depot.upkeep}/月`, amount: depAmt }] : []),
    ...(counts.stations ? [{ label: PASSENGER_SITES.station.label, meta: zh`${counts.stations} 座 × ¥${PASSENGER_SITES.station.upkeep}/月`, amount: stationAmt }] : []),
    ...(counts.piers ? [{ label: PASSENGER_SITES.pier.label, meta: zh`${counts.piers} 座 × ¥${PASSENGER_SITES.pier.upkeep}/月`, amount: pierAmt }] : []),
    ...(counts.airports ? [{ label: PASSENGER_SITES.airport.label, meta: zh`${counts.airports} 座 × ¥${PASSENGER_SITES.airport.upkeep}/月`, amount: airportAmt }] : []),
    ...(counts.docks ? [{ label: FREIGHT_SITES.dock.label, meta: zh`${counts.docks} 座 × ¥${FREIGHT_SITES.dock.upkeep}/月`, amount: dockAmt }] : []),
   ],
  });
 }

 const maintenanceRows = expenseRows.slice(1);
 const categories = [...SERVICE_KINDS, 'freight'] as const;
 const gross = (d: MonthBreakdown, k: typeof categories[number]) => k === 'freight' ? d.freight : d.svc[k];
 const split = (d: MonthBreakdown) => d.facilityPayrollByCategory
  ? categories.map(k => Math.min(gross(d, k), d.facilityPayrollByCategory![k]))
  : apportion(Math.min(d.facilityPayroll ?? 0, categories.reduce((sum, k) => sum+gross(d, k), 0)), categories.map(k => gross(d, k)));
 const payroll = (d: MonthBreakdown) => split(d).reduce((sum, n) => sum+n, 0);
 const maintenance = (d: MonthBreakdown) => split(d).map((n, i) => gross(d, categories[i])-n);
 if (payroll(detail) || spark(payroll).some(v => v > 0)) {
  const net = maintenance(detail);
  maintenanceRows.forEach((row, i) => {
   row.amount = net[i];
   row.spark = spark(d => maintenance(d)[i]);
   const items = apportion(row.amount, row.items.map(item => item.amount));
   row.items.forEach((item, j) => { item.amount = items[j]; });
  });
  expenseRows.push({ id: 'facilityPayroll', kind: 'expense', label: zh('工资'), amount: payroll(detail), spark: spark(payroll), items: [{ label: zh('工资'), amount: payroll(detail), meta: '' }] });
 }

 expenseRows.push(
  {
   id: 'transit', kind: 'expense', label: zh('公交'), amount: detail.transit, spark: spark(d => d.transit),
   items: [
    { label: zh('公交站台'), meta: zh`${c.stops} 座`, amount: busStopAmt },
    ...(c.tramStops || plan.tracks.length ? [
     { label: zh('电车站与轨道'), meta: zh`${c.tramStops} 站 · ${plan.tracks.length} 格轨`, amount: tramStopAmt + trackAmt },
    ] : []),
    ...(c.metroStops || plan.tunnels.length ? [{ label: zh('地铁站与隧道'), meta: zh`${c.metroStops} 站 · ${plan.tunnels.length} 格隧道`, amount: metroAmt }] : []),
    { label: zh('运营车辆'), meta: zh`${activeLines.length} 条可用线 · ${totalVehicles} 辆`, amount: busVehAmt },
   ],
  },
  {
   id: 'trees', kind: 'expense', label: zh('树木'), amount: detail.trees, spark: spark(d => d.trees),
   items: [{ label: zh('行道与绿地树木'), meta: zh`${fmt(c.trees)} 棵 × ¥0.2/月`, amount: detail.trees }],
  },
 );

 if (detail.loanInterest > 0 || spark(d => d.loanInterest).some(v => v > 0)) {
  const weights = s.loans.map(l => installmentFor(l).interest);
  const alloc = weights.some(w => w > 0) ? apportion(detail.loanInterest, weights) : [];
  const items: LedgerItem[] = s.loans.length > 0 && alloc.length === s.loans.length
   ? s.loans.map((l, i) => ({
      label: `${LOAN_TIERS[l.tier].label}${paren(`#${l.id}`)}`,
      meta: zh`待还本金 ${yuan(l.remaining)} · 月利率 ${(LOAN_TIERS[l.tier].monthlyRate * 100).toFixed(1)}%`,
      amount: alloc[i],
     }))
   : [{ label: zh('贷款利息'), meta: zh('上月已结清或无待还'), amount: detail.loanInterest }];
  expenseRows.push({
   id: 'loanInterest', kind: 'expense', label: zh('贷款利息'), amount: detail.loanInterest, spark: spark(d => d.loanInterest),
   items,
  });
 }

 if (detail.loanRepay > 0 || spark(d => d.loanRepay).some(v => v > 0)) {
  const weights = s.loans.map(l => installmentFor(l).principal);
  const alloc = weights.some(w => w > 0) ? apportion(detail.loanRepay, weights) : [];
  const items: LedgerItem[] = s.loans.length > 0 && alloc.length === s.loans.length
   ? s.loans.map((l, i) => ({
      label: `${LOAN_TIERS[l.tier].label}${paren(`#${l.id}`)}`,
      meta: zh`待还本金 ${yuan(l.remaining)} · 剩余 ${l.monthsLeft} 个月`,
      amount: alloc[i],
     }))
   : [{ label: zh('贷款本金'), meta: zh('上月已结清或无待还'), amount: detail.loanRepay }];
  expenseRows.push({
   id: 'loanRepay', kind: 'expense', label: zh('贷款本金'), amount: detail.loanRepay, spark: spark(d => d.loanRepay),
   items,
  });
 }

 for (const key of FUNDING_KEYS) {
  const label = fundingExpenseLabel(key), amount = detail.funding?.[key] ?? 0, history = spark(d => d.funding?.[key] ?? 0);
  if (amount > 0 || history.some(v => v > 0)) expenseRows.push({
   id: `funding-${key}`, kind: 'expense', label, amount, spark: history,
   items: [{ label, meta: key === 'fare' ? zh('每天按当天的票价计算补贴') : zh('按实际补贴或拨款结算'), amount }],
  });
 }

 for (const [id, label, kind] of [['installments', zh('工程分期'), 'expense'], ['reserveInterest', zh('储备金利息'), 'income']] as const) {
  const amount = detail[id] ?? 0, history = spark(d => d[id] ?? 0);
  if (amount > 0 || history.some(v => v > 0)) (kind === 'income' ? incomeRows : expenseRows).push({
   id, label, kind, amount, spark: history,
   items: [{ label, amount, meta: id === 'installments' ? zh('每月如约付一点，拆除后仍照常还款') : zh('月底结算前，三万元以上的部分生一点利息') }],
  });
 }
 const totalIncome = incomeRows.reduce((a, r) => a + r.amount, 0);
 const recurringIncome = totalIncome - detail.rewards;
 const totalExpense = expenseRows.reduce((a, r) => a + r.amount, 0);

 // Month-to-date progress & projected month-end
 const elapsedDays = s.day % 30;
 const rate = elapsedDays / 30;
 const scale = s.book.days ? 30 / s.book.days : 0;
 const bm = s.bookMore ?? { c: 0, i: 0, rewards: 0 };
 const projTaxR = s.book.days ? Math.round(s.book.r * scale) : Math.round((analysis?.econ?.stats?.taxR ?? 0) * 30);
 const projTaxTotal = s.book.days ? Math.round((s.book.r + s.book.b) * scale) : Math.round(((analysis?.econ?.stats?.taxR ?? 0) + (analysis?.econ?.stats?.taxB ?? 0)) * 30);
 const [projTaxC, projTaxI] = apportion(Math.max(0, projTaxTotal - projTaxR), [bm.c || (analysis?.econ?.stats?.taxC ?? 0), bm.i || (analysis?.econ?.stats?.taxI ?? 0)]);
 const policy = fundingOf(s);
 const fareAnalysis = analysis ?? (plan.lines.some(l => l.ok) ? analyze(city, s) : null);
 const remainingDays = 30 - elapsedDays;
 const projectedFare = projectedTransitFares(s.book, remainingDays, fareAnalysis?.transit.plan ?? plan,
  fareAnalysis?.traffic.transit.riders ?? 0, fareAnalysis?.traffic.transit.lines ?? [], policy.fare);
 const projFares = projectedFare.income;
 const projectedFundingBook = { ...s.fundingBook };
 for (const key of FUNDING_KEYS) {
  const daily = analysis?.econ.grants?.[key] ?? (elapsedDays > 0 ? s.fundingBook[key]/elapsedDays : 0);
  projectedFundingBook[key] += daily*remainingDays;
 }
 projectedFundingBook.festival = s.fundingBook.festival + FESTIVAL_FUND[policy.festival].daily*remainingDays;
 const projFunding = monthFunding(projectedFundingBook, projectedFare.subsidy);
 const rewardsSoFar = Math.round(bm.rewards);
 const curServices = sameBudget ? c.serviceUpkeep * s.budget : c.freightUpkeep * s.budget + SERVICE_KINDS.reduce((sum, k) => sum + c.upkeepByService[k] * serviceBudget(s, k), 0);
 const curTransit = transitUpkeep(c.stops, plan, c.tramStops, c.metroStops);
 const projRoads = Math.round(c.roadUpkeep);
 const projSvcTotal = Math.round(curServices);
 const projTrees = Math.round(c.trees * 0.2);
 const projTransit = Math.round(curTransit);
 const projSvcAlloc = apportion(projSvcTotal, [...SERVICE_KINDS.map(k => c.upkeepByService[k] * (sameBudget ? s.budget : serviceBudget(s, k))), c.freightUpkeep * s.budget]);
 const projSvcMap = Object.fromEntries(SERVICE_KINDS.map((k, idx) => [k, projSvcAlloc[idx]])) as Record<ServiceKind, number>;
 const pendingLoans = s.free ? { principalPaid: 0, interestPaid: 0 } : settleLoansMonthEnd(s.loans);
 const projLoanInterest = pendingLoans.interestPaid;
 const projLoanRepay = pendingLoans.principalPaid;

 const projectedIncome = projTaxTotal + projFares + reserveInterest(s.money, s.free);
 const projectedUpkeep = projRoads + projSvcTotal + projTrees + projTransit + projLoanInterest + projLoanRepay + totalFunding(projFunding) + settleInstallments(s.free ? [] : s.installments).paid;
 const projectedNet = projectedIncome - projectedUpkeep;
 const taxSoFar = Math.round(s.book.r + s.book.b);
 const incomeSoFar = Math.round(taxSoFar + projFares * rate + rewardsSoFar);
 const upkeepSoFar = Math.round((projRoads + projSvcTotal + projTrees + projTransit + projectedFare.subsidy) * rate + totalFunding(s.fundingBook));

 const mtd: MonthToDate = {
  elapsedDays,
  totalDays: 30,
  incomeSoFar,
  upkeepSoFar,
  netSoFar: incomeSoFar - upkeepSoFar,
  projectedIncome,
  projectedUpkeep,
  projectedNet,
  projectedEndMoney: s.free ? null : Math.round(s.money + projectedNet),
 };

 const forecast = cashForecast(s);
 const changeNote = buildChangeNote(
  s,
  detail,
  { r: projTaxR, c: projTaxC, i: projTaxI, fares: projFares, roads: projRoads, svc: projSvcMap, freight: projSvcAlloc[SERVICE_KINDS.length], transit: projTransit, trees: projTrees, loanInterest: projLoanInterest, loanRepay: projLoanRepay, installments: settleInstallments(s.free ? [] : s.installments).paid, reserveInterest: reserveInterest(s.money, s.free), funding: projFunding },
  rewardsSoFar,
 );

 return {
  settled,
  monthLabel,
  recurringIncome,
  rewardsIncome: detail.rewards,
  totalIncome,
  totalExpense,
  net: totalIncome - totalExpense,
  incomeRows,
  expenseRows,
  mtd,
  forecast,
  changeNote,
 };
}
