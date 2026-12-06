// Delta-neutral funding carry: long spot + short USDⓈ-M perpetual of the same coin, same quantity.
// Simulated hour by hour on real Binance spot, perpetual and funding data. Entry/exit by rules on the
// recent average funding rate (decided at the close of an hour, executed at the next hour's open).

import { getCandles } from './candles.ts';
import { resolveSymbol } from './universe.ts';
import { curveStats, parseTime } from './services.ts';

const HOUR = 3_600_000;
const DAY = 86_400_000;

export interface CarryRule {
  label?: string;
  /** Number of past funding events averaged for the signal. */
  lookbackEvents?: number;
  /** Enter when the average funding per event (in %, e.g. 0.01) is >= entryPct. */
  entryPct?: number;
  /** Exit when the average funding per event (in %) is <= exitPct. */
  exitPct?: number;
  /** Minimum holding time before an exit is allowed. */
  minHoldHours?: number;
}

export interface CarryInput {
  pairs: string[];
  periods?: { from?: unknown; to?: unknown; label?: string }[];
  from?: unknown; to?: unknown;
  rules?: CarryRule[];
  costMultipliers?: number[];
  spotFeePct?: number;
  perpFeePct?: number;
  slippageBps?: number;
  leverage?: number;
  allocationPct?: number;
  initialCapital?: number;
  /** Resize both legs when the notional drifts more than this % from its target (0 = never). Default 10. */
  rebalancePct?: number;
}

/** Hourly bars of both legs, aligned and packed (one pair can hold ~60k hours). */
interface Leg { o: Float64Array; h: Float64Array; c: Float64Array }
interface PairData { pair: string; spotId: string; perpId: string; hours: Float64Array; spot: Leg; perp: Leg; funding: Map<number, number>; fundingTimes: Float64Array; fundingRates: Float64Array }

const r2 = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);
const bad = (msg: string) => Object.assign(new Error(msg), { statusCode: 400 });

async function loadPair(pair: string, from: number, to: number): Promise<PairData> {
  const ticker = pair.replace(/^BINANCE:/i, '').replace(/\.P$/i, '').toUpperCase();
  const spot = resolveSymbol(`BINANCE:${ticker}`);
  const perp = resolveSymbol(`BINANCE:${ticker}.P`);
  const fund = resolveSymbol(`BINANCE:${ticker}.P_FUNDING`);
  if (!spot || spot.exchange !== 'BINANCE') throw bad(`No Binance spot market for ${ticker}`);
  if (!perp || !fund) throw bad(`No Binance USDⓈ-M perpetual for ${ticker}`);
  const opt = { maxBars: 500_000 };
  const [s, p, f] = await Promise.all([
    getCandles(spot, '60', { from, to }, opt),
    getCandles(perp, '60', { from, to }, opt),
    getCandles(fund, '60', { from: from - 90 * DAY, to }, opt),
  ]);
  // align on hours where both legs traded, packed into typed arrays (the Bar objects can be collected)
  const pm = new Map<number, number>();
  p.bars.forEach((x, i) => pm.set(x.t, i));
  const idx: [number, number][] = [];
  s.bars.forEach((x, i) => { const j = pm.get(x.t); if (j != null) idx.push([i, j]); });
  const n = idx.length;
  const hours = new Float64Array(n);
  const spotL: Leg = { o: new Float64Array(n), h: new Float64Array(n), c: new Float64Array(n) };
  const perpL: Leg = { o: new Float64Array(n), h: new Float64Array(n), c: new Float64Array(n) };
  idx.forEach(([i, j], k) => {
    const x = s.bars[i], y = p.bars[j];
    hours[k] = x.t; spotL.o[k] = x.o; spotL.h[k] = x.h; spotL.c[k] = x.c; perpL.o[k] = y.o; perpL.h[k] = y.h; perpL.c[k] = y.c;
  });
  const funding = new Map(f.bars.map((x) => [x.t, x.c]));
  return { pair: ticker, spotId: spot.id, perpId: perp.id, hours, spot: spotL, perp: perpL, funding, fundingTimes: Float64Array.from(f.bars, (x) => x.t), fundingRates: Float64Array.from(f.bars, (x) => x.c) };
}

interface SimCfg { rebalance: number; from: number; to: number; rule: Required<Omit<CarryRule, 'label'>>; spotFee: number; perpFee: number; slip: number; lev: number; alloc: number; capital: number }

function simulate(d: PairData, c: SimCfg) {
  const { rule } = c;
  let i0 = d.hours.findIndex((t) => t >= c.from);
  if (i0 < 0) return null;
  let i1 = d.hours.length - 1;
  while (i1 >= i0 && d.hours[i1] > c.to) i1--;
  if (i1 <= i0) return null;

  let cash = c.capital, qty = 0, spotEntry = 0, perpEntry = 0, entryTime = 0, margin = 0;
  let pending: 'enter' | 'exit' | null = null;
  let rebalances = 0;
  let fundingIncome = 0, fees = 0, slipCost = 0, basisPnl = 0, trades = 0, hoursIn = 0, maxMarginUse = 0, fundingEvents = 0;
  const daily: [number, number][] = [];
  const yearly = new Map<number, { start: number; end: number }>();
  // funding pointer for the signal (events with t <= current hour)
  let fp = 0;
  const window: number[] = [];

  const equityAt = (spotPx: number, perpPx: number) => cash + qty * spotPx + qty * (perpEntry - perpPx);

  for (let i = i0; i <= i1; i++) {
    const t = d.hours[i];
    const s = { o: d.spot.o[i], h: d.spot.h[i], c: d.spot.c[i] }, p = { o: d.perp.o[i], h: d.perp.h[i], c: d.perp.c[i] };
    // 1) execute the pending order at this hour's open
    if (pending === 'enter' && qty === 0) {
      const eq = cash;
      const notional = (eq * c.alloc * c.lev) / (c.lev + 1);
      const sFill = s.o * (1 + c.slip), pFill = p.o * (1 - c.slip);
      qty = notional / sFill;
      spotEntry = sFill; perpEntry = pFill; entryTime = t; margin = notional / c.lev;
      const fee = qty * sFill * c.spotFee + qty * pFill * c.perpFee;
      cash -= qty * sFill + fee;
      fees += fee; slipCost += qty * (s.o * c.slip + p.o * c.slip); trades++;
    } else if (pending === 'exit' && qty > 0) {
      const sFill = s.o * (1 - c.slip), pFill = p.o * (1 + c.slip);
      const fee = qty * sFill * c.spotFee + qty * pFill * c.perpFee;
      cash += qty * sFill + qty * (perpEntry - pFill) - fee;
      basisPnl += qty * (sFill - spotEntry) + qty * (perpEntry - pFill);
      fees += fee; slipCost += qty * (s.o * c.slip + p.o * c.slip);
      qty = 0;
    }
    pending = null;
    // 1b) keep the hedge at a constant share of equity: resize both legs when the notional drifts
    //     more than rebalancePct from its target (spot gains/losses are moved to/from the perp margin)
    if (qty > 0 && c.rebalance > 0) {
      const eqOpen = cash + qty * s.o + qty * (perpEntry - p.o);
      const target = (eqOpen * c.alloc * c.lev) / (c.lev + 1) / s.o;
      if (Math.abs(qty - target) / target > c.rebalance) {
        const dq = target - qty; // > 0: buy spot / sell more perp
        // realise both legs at the open and restart their entry prices (perp margin top-up/withdrawal)
        cash += qty * (perpEntry - p.o);
        basisPnl += qty * (s.o - spotEntry) + qty * (perpEntry - p.o);
        spotEntry = s.o; perpEntry = p.o;
        const slip = Math.abs(dq) * (s.o + p.o) * c.slip;               // adverse fills on both legs
        const fee = Math.abs(dq) * (s.o * c.spotFee + p.o * c.perpFee);
        cash -= dq * s.o + slip + fee;
        basisPnl -= slip;
        fees += fee; slipCost += slip; rebalances++;
        qty = target; margin = (target * p.o) / c.lev;
      }
    }
    // 2) funding settled at this hour (must have held the position before the timestamp)
    const rate = d.funding.get(t);
    if (rate != null && qty > 0 && entryTime < t) {
      const pay = qty * p.o * (rate / 100); // short receives positive funding
      cash += pay; fundingIncome += pay; fundingEvents++;
    }
    if (qty > 0) {
      hoursIn++;
      if (margin > 0) maxMarginUse = Math.max(maxMarginUse, (qty * (p.h - perpEntry)) / margin);
    }
    // 3) mark at the close
    const eq = equityAt(s.c, p.c);
    const day = Math.floor(t / DAY) * DAY;
    if (daily.length && daily[daily.length - 1][0] === day) daily[daily.length - 1][1] = eq; else daily.push([day, eq]);
    const y = new Date(t).getUTCFullYear();
    const yr = yearly.get(y);
    if (yr) yr.end = eq; else yearly.set(y, { start: daily.length > 1 ? daily[daily.length - 2][1] : c.capital, end: eq });
    // 4) signal at the close of this hour, using funding events up to the end of the hour
    while (fp < d.fundingTimes.length && d.fundingTimes[fp] <= t) {
      window.push(d.fundingRates[fp++]);
      if (window.length > rule.lookbackEvents) window.shift();
    }
    if (i < i1 && window.length >= rule.lookbackEvents) {
      const avg = window.reduce((a, b) => a + b, 0) / window.length;
      if (qty === 0 && avg >= rule.entryPct) pending = 'enter';
      else if (qty > 0 && avg <= rule.exitPct && t + HOUR - entryTime >= rule.minHoldHours * HOUR) pending = 'exit';
    }
  }
  // close any open position at the last close, paying exit costs (conservative)
  const last = i1;
  if (qty > 0) {
    const s = { c: d.spot.c[last] }, p = { c: d.perp.c[last] };
    const sFill = s.c * (1 - c.slip), pFill = p.c * (1 + c.slip);
    const fee = qty * sFill * c.spotFee + qty * pFill * c.perpFee;
    cash += qty * sFill + qty * (perpEntry - pFill) - fee;
    basisPnl += qty * (sFill - spotEntry) + qty * (perpEntry - pFill);
    fees += fee; slipCost += qty * (s.c * c.slip + p.c * c.slip);
    qty = 0;
    daily[daily.length - 1][1] = cash;
    const y = new Date(d.hours[last]).getUTCFullYear();
    yearly.get(y)!.end = cash;
  }
  const n = i1 - i0 + 1;
  const st = curveStats([daily[0][0], ...daily.map((x) => x[0] + DAY)], [1, ...daily.map((x) => x[1] / c.capital)]);
  const yearsIn = (hoursIn * HOUR) / (365.25 * DAY);
  return {
    from: new Date(d.hours[i0]).toISOString(), to: new Date(d.hours[i1]).toISOString(),
    ...st,
    finalEquity: r2(cash), trades, rebalances, timeInMarketPct: r2((hoursIn / n) * 100),
    fundingIncome: r2(fundingIncome), basisPnl: r2(basisPnl), fees: r2(fees), slippageCost: r2(slipCost), fundingEvents,
    fundingYieldWhileInPct: yearsIn > 0 ? r2((fundingIncome / (c.capital * c.alloc * c.lev / (c.lev + 1))) / yearsIn * 100) : null,
    maxPerpLossVsMarginPct: r2(maxMarginUse * 100),
    liquidationRiskIsolated: maxMarginUse >= 0.9,
    yearly: Object.fromEntries([...yearly].map(([y, v]) => [y, r2((v.end / v.start - 1) * 100)])),
    _daily: daily,
  };
}

export async function backtestCarry(p: CarryInput) {
  const pairs = [...new Set((p.pairs ?? []).map(String))];
  if (!pairs.length || pairs.length > 12) throw bad('pairs must list 1 to 12 coins, e.g. ["BTCUSDT","ETHUSDT"]');
  const periods = (p.periods?.length ? p.periods : [{ from: p.from, to: p.to }]).map((x, i) => ({
    label: x.label ?? `#${i + 1}`, from: parseTime(x.from) ?? Date.UTC(2019, 8, 1), to: parseTime(x.to) ?? Date.now(),
  }));
  if (periods.length > 6) throw bad('At most 6 periods');
  const rules = (p.rules?.length ? p.rules : [{}]).map((r, i) => ({
    label: r.label ?? `rule${i + 1}`,
    lookbackEvents: Math.max(1, Math.min(500, Math.round(r.lookbackEvents ?? 9))),
    entryPct: r.entryPct ?? 0.01,
    exitPct: r.exitPct ?? 0,
    minHoldHours: Math.max(0, r.minHoldHours ?? 0),
  }));
  if (rules.length > 8) throw bad('At most 8 rules');
  const mults = p.costMultipliers?.length ? [...new Set(p.costMultipliers.map(Number))] : [1];
  if (mults.length > 3 || mults.some((m) => !(m >= 0 && m <= 10))) throw bad('costMultipliers: up to 3 values between 0 and 10');
  const lev = p.leverage ?? 1;
  if (!(lev >= 1 && lev <= 5)) throw bad('leverage must be between 1 and 5');
  const alloc = (p.allocationPct ?? 100) / 100;
  if (!(alloc > 0 && alloc <= 1)) throw bad('allocationPct must be in (0, 100]');
  const capital = p.initialCapital ?? 10_000;
  const rebal = (p.rebalancePct ?? 10) / 100;
  if (!(rebal >= 0 && rebal <= 1)) throw bad('rebalancePct must be between 0 and 100');
  const base = { spotFee: (p.spotFeePct ?? 0.1) / 100, perpFee: (p.perpFeePct ?? 0.05) / 100, slip: (p.slippageBps ?? 2) / 10_000 };

  const t0 = Date.now();
  const lo = Math.min(...periods.map((x) => x.from)), hi = Math.max(...periods.map((x) => x.to));
  // one pair at a time: the raw hourly Bar objects of a pair are large, the packed arrays are small
  const loaded: any[] = [];
  for (const pair of pairs) {
    try { loaded.push(await loadPair(pair, lo, hi)); } catch (e: any) { loaded.push({ pair, error: String(e?.message ?? e) }); }
  }

  const rows: any[] = [];
  const portfolio: any[] = [];
  for (const m of mults) for (const rule of rules) for (const per of periods) {
    const curves: [number, number][][] = [];
    for (const d of loaded) {
      const row: any = { pair: d.pair, rule: rule.label, period: per.label, costMultiplier: m };
      if (d.error) { rows.push({ ...row, error: d.error }); continue; }
      const r = simulate(d, { rebalance: rebal, from: per.from, to: per.to, rule, spotFee: base.spotFee * m, perpFee: base.perpFee * m, slip: base.slip * m, lev, alloc, capital });
      if (!r) { rows.push({ ...row, error: 'no overlapping spot/perp data in this period' }); continue; }
      const { _daily, ...rest } = r;
      curves.push(_daily.map(([t, e]) => [t, e / capital]));
      rows.push({ ...row, ...rest });
    }
    if (curves.length > 1) {
      const start = Math.floor(per.from / DAY) * DAY;
      const end = Math.max(...curves.map((c) => c[c.length - 1][0]));
      const days: number[] = [];
      for (let t = Math.max(start, Math.min(...curves.map((c) => c[0][0]))); t <= end; t += DAY) days.push(t);
      const v = days.map(() => 0);
      for (const c of curves) {
        let k = -1;
        for (let i = 0; i < days.length; i++) {
          while (k + 1 < c.length && c[k + 1][0] <= days[i]) k++;
          v[i] += (k < 0 ? 1 : c[k][1]) / curves.length;
        }
      }
      const okRows = rows.filter((r) => r.rule === rule.label && r.period === per.label && r.costMultiplier === m && r.error == null);
      portfolio.push({
        rule: rule.label, period: per.label, costMultiplier: m, pairs: curves.length,
        ...curveStats([days[0], ...days.map((t) => t + DAY)], [1, ...v]),
        trades: okRows.reduce((a, r) => a + r.trades, 0),
        avgTimeInMarketPct: r2(okRows.reduce((a, r) => a + r.timeInMarketPct, 0) / okRows.length),
        anyLiquidationRiskIsolated: okRows.some((r) => r.liquidationRiskIsolated),
      });
    }
  }
  return {
    ms: Date.now() - t0,
    settings: { rebalancePct: rebal * 100, spotFeePct: base.spotFee * 100, perpFeePct: base.perpFee * 100, slippageBps: base.slip * 10_000, leverage: lev, allocationPct: alloc * 100, initialCapital: capital, rules },
    note: 'Long spot + short perpetual, same quantity, hourly bars (both legs must trade). Signal = mean of the last lookbackEvents funding rates (in % per event, known at settlement); decided at an hour close, filled at the next hour open with slippage on both legs and fees on all 4 legs. Funding is received/paid on every settlement strictly after entry and before exit (mark = perp open of that hour). Capital = spot notional + perp margin (notional / leverage); while in, both legs are resized when the notional drifts more than rebalancePct from equity x allocation x L/(L+1) (paying fees and slippage), which assumes spot gains can be moved to the perp margin (and back); maxPerpLossVsMarginPct is measured since the last rebalance; idle cash earns nothing, so compare with a stablecoin yield. Open positions are closed at the end with costs. maxPerpLossVsMarginPct >= 90 means an isolated-margin short would have been liquidated (cross/portfolio margin with the spot as collateral avoids it). Portfolio = equal capital per pair, no rebalancing.',
    portfolio: portfolio.length ? portfolio : undefined,
    rows,
  };
}
