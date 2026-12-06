// Robustness report: "can I trust this backtest?"
//
// One strategy, one symbol, one period -> eight automatic checks, a 0-100 score and a verdict with
// one plain sentence per reason. Every check re-runs the same script with something changed
// (cost level, nearby parameters, other symbols, sub-periods) or re-reads the base run (years,
// regimes, trade concentration, deflated Sharpe). Nothing here is fitted: thresholds are fixed and
// listed in METHOD so agents and people can see exactly why a strategy passed or failed.

import { summarize } from '../shared/report.ts';
import { tfKey } from '../shared/timeframes.ts';
import { getCandles } from './candles.ts';
import { runScript } from './engine/pool.ts';
import { fundingForTrades, parseTime, symbolOrThrow, validate, curveStats } from './services.ts';
import { tbillGrowth } from './sources/tbill.ts';
import { countTrials } from './trials.ts';
import { resolveSymbol } from './universe.ts';

const DAY = 86_400_000;
const BUDGET_MS = 85_000; // stay under the proxy's 100 s timeout
const CONCURRENCY = 4;

export interface RobustnessInput {
  source: string; symbol: string; timeframe: string; from?: unknown; to?: unknown;
  inputs?: Record<string, unknown>; properties?: Record<string, unknown>;
  /** Variants of this strategy already tried (optimizer runs, manual tweaks...). Raises the bar of the deflated Sharpe. */
  trials?: number;
  /** Last part of the period kept as a reserve (10-50 %, default 30). */
  holdoutPct?: number;
  /** Symbols for the "same rules elsewhere" check; default: 5 large liquid markets of the same type. */
  compareSymbols?: string[];
}

type Status = 'pass' | 'warn' | 'fail' | 'skipped';
interface Check { id: string; title: string; status: Status; score: number; max: number; summary: string; details: any }

const METHOD = {
  scoring: 'Eight checks add up to 100 points. Caps: a strategy that loses money scores at most 25; fewer than 30 closed trades or a deflated Sharpe probability under 50 % cap it at 60, under 20 % at 44; a profit that disappears without the top 10 % trades, or an edge over exposure-matched buy & hold that comes from a minority of years (top two years > 80 % of it), caps it at 69.',
  verdicts: { reliable: '>= 70', doubtful: '45-69', likely_overfit: '< 45', not_profitable: 'net profit <= 0' },
  years: 'Calendar years with at least 60 days and some time in the market. Regime of a year from the asset itself: buy & hold > +20 % bull, < -20 % bear, otherwise sideways. Half the points for profitable years, half for years beating buy & hold x that year\'s exposure (the edge). Penalised when the best year makes over 70 % of the growth or two years make over 80 % of the edge.',
  costs: 'Re-run with commission x2 (at least 0.1 % per side for percent commissions) and slippage x2 (at least 5 bp of the median price, in ticks). Pass: still profitable and keeps >= 50 % of the base return.',
  parameters: 'Each numeric input (up to 4) moved to x0.5, x0.8, x1.2 and x1.5 of its value, one at a time, plus all of them together at x0.6, x0.8, x1.25 and x1.6 (integers rounded, min/max respected). Pass: >= 75 % of the neighbours profitable and >= 50 % of them keep half of the base return.',
  symbols: 'Same rules, inputs and period on up to 5 other liquid markets of the same type. Half the points for profitable markets, half for markets beating exposure-matched buy & hold; fewer than 3 profitable caps the check at 7/15.',
  benchmark: 'Against 3-month T-bills (FRED DTB3, previous business day rate / 365, compounded daily), buy & hold of the period, and buy & hold x exposure (being in the market as often as the strategy).',
  concentration: 'Each closed trade as a return on the equity it was opened with, compounded without the best 10 % (rounded up); and the total return without the best calendar month. Pass: both stay positive.',
  holdout: 'The period is split into development (first part) and reserve (last holdoutPct %), each run on its own. Pass: the reserve is profitable and beats buy & hold x exposure. It is only a true out-of-sample test if the reserve was not looked at while designing.',
  deflatedSharpe: 'Bailey & López de Prado (2014). Daily equity returns; the Sharpe is compared with the maximum Sharpe expected from N trials of pure noise, using the Sharpe estimator variance with the returns\' skewness and kurtosis. Pass: probability >= 95 %. N = max(declared trials, variants counted for this workspace and strategy title, 1).',
};

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const r2 = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);
const pct = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? 'n/a' : `${x >= 0 ? '+' : ''}${x.toLocaleString('en-US', { maximumFractionDigits: x !== 0 && Math.abs(x) < 10 ? 1 : 0 })} %`);
const statusOf = (score: number, max: number): Status => (score >= max * 0.75 ? 'pass' : score >= max * 0.4 ? 'warn' : 'fail');

// ---- normal distribution
function normCdf(x: number) {
  // Abramowitz-Stegun 7.1.26 via erf
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return x >= 0 ? (1 + y) / 2 : (1 - y) / 2;
}
function normInv(p: number) {
  // Acklam's rational approximation
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const q = Math.min(Math.max(p, 1e-12), 1 - 1e-12);
  if (q < 0.02425) { const u = Math.sqrt(-2 * Math.log(q)); return (((((c[0] * u + c[1]) * u + c[2]) * u + c[3]) * u + c[4]) * u + c[5]) / ((((d[0] * u + d[1]) * u + d[2]) * u + d[3]) * u + 1); }
  if (q > 1 - 0.02425) { const u = Math.sqrt(-2 * Math.log(1 - q)); return -(((((c[0] * u + c[1]) * u + c[2]) * u + c[3]) * u + c[4]) * u + c[5]) / ((((d[0] * u + d[1]) * u + d[2]) * u + d[3]) * u + 1); }
  const u = q - 0.5, r = u * u;
  return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * u / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1);
}

/** Deflated Sharpe ratio on per-period returns, for N independent trials. */
export function deflatedSharpe(rets: number[], trials: number) {
  const T = rets.length;
  if (T < 30) return null;
  const m = rets.reduce((a, b) => a + b, 0) / T;
  const dev = rets.map((r) => r - m);
  const v = dev.reduce((a, x) => a + x * x, 0) / (T - 1);
  const sd = Math.sqrt(v);
  if (!(sd > 0)) return null;
  const skew = dev.reduce((a, x) => a + x ** 3, 0) / T / sd ** 3;
  const kurt = dev.reduce((a, x) => a + x ** 4, 0) / T / sd ** 4; // non-excess (normal = 3)
  const sr = m / sd;
  const k = Math.max(1e-9, 1 - skew * sr + ((kurt - 1) / 4) * sr * sr);
  const varSr = k / (T - 1);
  const N = Math.max(1, Math.round(trials));
  const g = 0.5772156649015329;
  const sr0 = N > 1 ? Math.sqrt(varSr) * ((1 - g) * normInv(1 - 1 / N) + g * normInv(1 - 1 / (N * Math.E))) : 0;
  const prob = normCdf(((sr - sr0) * Math.sqrt(T - 1)) / Math.sqrt(k));
  return { probability: prob, sharpeAnnual: sr * Math.sqrt(365), expectedMaxSharpeAnnual: sr0 * Math.sqrt(365), skew, kurtosis: kurt, days: T, trials: N };
}

async function pool<T>(tasks: (() => Promise<T>)[], n: number) {
  const out: T[] = new Array(tasks.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, tasks.length) }, async () => { while (i < tasks.length) { const k = i++; out[k] = await tasks[k](); } }));
  return out;
}

const PEERS = ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'BNBUSDT', 'XRPUSDT', 'DOGEUSDT', 'ADAUSDT'];

export async function robustnessReport(p: RobustnessInput, ws: string | null = null) {
  const t0 = Date.now();
  const deadline = t0 + BUDGET_MS;
  const sym = symbolOrThrow(p.symbol);
  const v = validate(p.source);
  if (!v.ok) throw Object.assign(new Error(`Pine error: ${(v as any).error}`), { statusCode: 400 });
  if ((v as any).declaration !== 'strategy') throw Object.assign(new Error('The robustness report needs a strategy() script'), { statusCode: 400 });
  const holdout = Math.min(0.5, Math.max(0.1, (p.holdoutPct ?? 30) / 100));
  const from = parseTime(p.from), to = parseTime(p.to);
  const prop = (n: string) => p.properties?.[n] ?? (v as any).properties?.find((x: any) => x.name === n)?.value;

  const isPerp = (id: string) => resolveSymbol(id)?.exchange === 'BINANCE_FUTURES';
  async function run(o: { symbol?: string; from?: number; to?: number; inputs?: Record<string, unknown>; properties?: Record<string, unknown>; curve?: boolean }) {
    const s = o.symbol ?? sym.id;
    const r = await runScript({
      source: p.source, symbol: s, timeframe: p.timeframe, from: o.from ?? from, to: o.to ?? to,
      inputs: { ...p.inputs, ...o.inputs }, properties: { ...p.properties, ...o.properties },
      includeTrades: !!o.curve || isPerp(s), includeCurve: !!o.curve,
    });
    if (r.kind !== 'strategy' || !r.report) throw new Error('not a strategy() script');
    const x = summarize(r.report);
    const fund = isPerp(s) ? await fundingForTrades(s, r.trades, r.to) : null;
    const netPct = fund ? x.netProfitPct + (fund.fundingPnl / x.initialCapital) * 100 : x.netProfitPct;
    return { r, x, netPct, fundingPnl: fund?.fundingPnl };
  }
  /** Run unless the time budget is gone. */
  const guarded = <T,>(fn: () => Promise<T>) => async (): Promise<T | { error: string }> => {
    if (Date.now() > deadline) return { error: 'skipped: time budget exhausted' };
    try { return await fn(); } catch (e: any) { return { error: String(e?.message ?? e) }; }
  };

  // ---------------------------------------------------------------- base run
  const base = await run({ curve: true });
  const rep = base.r.report;
  const daily: [number, number, number, number][] = rep.daily ?? [];
  if (daily.length < 30) throw Object.assign(new Error('The period is too short for a robustness report (fewer than 30 days)'), { statusCode: 400 });
  const ic = base.x.initialCapital;
  const firstBar = await getCandles(sym, p.timeframe, { from: base.r.from, limit: 1 });
  const open0 = firstBar.bars[0]?.o ?? daily[0][2];
  const lastClose = daily[daily.length - 1][2];
  const bhPct = ((lastClose - open0) / open0) * 100;
  const exposure = base.x.exposurePct;
  const closed = (base.r.trades ?? []).filter((t: any) => !t.open);
  const startT = base.r.from as number, endT = base.r.to as number;

  // ---------------------------------------------------------------- variant runs (in parallel)
  // costs
  const commType = String(prop('commission_type') ?? 'percent');
  const isPctComm = /percent/i.test(commType);
  const comm = Number(prop('commission_value') ?? 0), slip = Number(prop('slippage') ?? 0);
  const closes = daily.map((d) => d[2]).sort((a, b) => a - b);
  const medPx = closes[closes.length >> 1];
  const tick = sym.mintick ?? 0.01;
  const slip5bp = Math.max(1, Math.ceil((medPx * 0.0005) / tick));
  const stressComm = isPctComm ? Math.max(comm * 2, 0.1) : comm * 2;
  const stressSlip = Math.max(slip * 2, slip5bp);

  // parameters
  const numeric = ((v as any).inputs ?? []).filter((i: any) => (i.type === 'int' || i.type === 'float') && typeof i.defval === 'number').slice(0, 4);
  const neighbours: { input: string; value: number | string; factor: number; set: Record<string, number> }[] = [];
  const moved = (inp: any, cur: number, f: number) => {
    let val = cur * f;
    if (inp.type === 'int') val = Math.round(val);
    if (inp.minval != null) val = Math.max(Number(inp.minval), val);
    if (inp.maxval != null) val = Math.min(Number(inp.maxval), val);
    return inp.type === 'int' ? val : Math.round(val * 1e6) / 1e6;
  };
  for (const inp of numeric) {
    const title = inp.title ?? inp.name;
    const cur = Number(p.inputs?.[title] ?? inp.defval);
    if (!Number.isFinite(cur) || cur === 0) continue;
    const seen = new Set<number>([cur]);
    for (const f of [0.5, 0.8, 1.2, 1.5]) {
      const val = moved(inp, cur, f);
      if (seen.has(val)) continue;
      seen.add(val);
      neighbours.push({ input: title, value: val, factor: f, set: { [title]: val } });
    }
  }
  // all numeric inputs scaled together (e.g. both lengths of a moving-average cross)
  const movable = numeric.map((inp: any) => ({ inp, title: inp.title ?? inp.name, cur: Number(p.inputs?.[inp.title ?? inp.name] ?? inp.defval) })).filter((x: any) => Number.isFinite(x.cur) && x.cur !== 0);
  if (movable.length >= 2) {
    const seenJoint = new Set<string>();
    for (const f of [0.6, 0.8, 1.25, 1.6]) {
      const set = Object.fromEntries(movable.map((x: any) => [x.title, moved(x.inp, x.cur, f)]));
      const key = JSON.stringify(set);
      if (movable.every((x: any) => set[x.title] === x.cur) || seenJoint.has(key)) continue;
      seenJoint.add(key);
      neighbours.push({ input: 'all together', value: Object.entries(set).map(([k, v]) => `${k} ${v}`).join(', '), factor: f, set });
    }
  }

  // other symbols
  const perp = sym.exchange === 'BINANCE_FUTURES';
  const peerIds = (p.compareSymbols?.length ? p.compareSymbols.map(String) : PEERS.map((t) => (perp ? `BINANCE:${t}.P` : `BINANCE:${t}`)))
    .filter((id) => { const s = resolveSymbol(id); return s && s.id !== sym.id && s.base !== sym.base; })
    .slice(0, p.compareSymbols?.length ? 8 : 5);

  // holdout split
  const cut = Math.round(startT + (endT - startT) * (1 - holdout));

  const tasks = [
    guarded(() => run({ properties: { commission_value: stressComm, slippage: stressSlip } })),
    guarded(() => run({ to: cut })),
    guarded(() => run({ from: cut + 1, to: endT })),
    ...neighbours.map((n) => guarded(() => run({ inputs: n.set }))),
    ...peerIds.map((id) => guarded(async () => {
      const res = await run({ symbol: id });
      const s = resolveSymbol(id)!;
      const [f, l] = await Promise.all([getCandles(s, p.timeframe, { from: res.r.from, limit: 1 }), getCandles(s, p.timeframe, { from: res.r.to, limit: 1 })]);
      const o = f.bars[0]?.o, c = l.bars[0]?.c;
      return { ...res, bh: o && c ? ((c - o) / o) * 100 : res.x.buyHoldReturnPct };
    })),
  ];
  const [tbill, results] = await Promise.all([
    tbillGrowth(startT, endT + 1).catch(() => null),
    pool(tasks, CONCURRENCY),
  ]);
  const [stress, dev, res, ...rest] = results as any[];
  const nbRes = rest.slice(0, neighbours.length);
  const peerRes = rest.slice(neighbours.length);

  const checks: Check[] = [];
  const baseRet = base.netPct;

  // ---------------------------------------------------------------- 1. years and regimes
  {
    const years: any[] = [];
    let prevEq = ic, prevPx = open0, cur: any = null;
    for (const [t, eq, px, inPos] of daily) {
      const y = new Date(t).getUTCFullYear();
      if (!cur || cur.year !== y) {
        if (cur) { years.push(cur); prevEq = cur.endEq; prevPx = cur.endPx; }
        cur = { year: y, startEq: prevEq, startPx: prevPx, days: 0, inPos: 0 };
      }
      cur.endEq = eq; cur.endPx = px; cur.days++; cur.inPos += inPos;
    }
    if (cur) years.push(cur);
    const rows = years.map((y) => {
      const ret = (y.endEq / y.startEq - 1) * 100, bh = (y.endPx / y.startPx - 1) * 100, expo = y.inPos / y.days;
      return {
        year: y.year, days: y.days, partial: y.days < 300 || undefined, returnPct: r2(ret), buyHoldPct: r2(bh), exposurePct: r2(expo * 100),
        passiveAtExposurePct: r2(bh * expo), edgePct: r2(ret - bh * expo), regime: bh > 20 ? 'bull' : bh < -20 ? 'bear' : 'sideways', counted: y.days >= 60 && y.inPos > 0,
      };
    });
    const counted = rows.filter((r) => r.counted);
    const positive = counted.filter((r) => r.returnPct! > 0).length;
    const withEdge = counted.filter((r) => r.edgePct! > 0).length;
    const logs = counted.map((r) => Math.log(1 + r.returnPct! / 100));
    const totalLog = logs.reduce((a, b) => a + b, 0);
    const best = counted.length ? counted[logs.indexOf(Math.max(...logs))] : null;
    const bestShare = totalLog > 0 && best ? Math.log(1 + best.returnPct! / 100) / totalLog : null;
    const withoutBest = best ? (Math.exp(totalLog) / (1 + best.returnPct! / 100) - 1) * 100 : null;
    // where does the edge over exposure-matched buy & hold come from?
    const edgeLogs = counted.map((r) => Math.log(1 + r.returnPct! / 100) - Math.log(Math.max(1e-9, 1 + r.passiveAtExposurePct! / 100)));
    const edgeTotal = edgeLogs.reduce((a, b) => a + b, 0);
    const edgePos = edgeLogs.filter((x) => x > 0).sort((a, b) => b - a);
    const top2Edge = edgeTotal > 0 && edgePos.length ? (edgePos[0] + (edgePos[1] ?? 0)) / edgeTotal : null;
    const edgeYears = counted.filter((_, i) => edgeLogs[i] > 0).sort((a, b) => b.edgePct! - a.edgePct!).slice(0, 2).map((r) => r.year).sort();
    const regimes = (['bull', 'bear', 'sideways'] as const).map((g) => {
      const rs = counted.filter((r) => r.regime === g);
      if (!rs.length) return null;
      const comp = (k: 'returnPct' | 'buyHoldPct' | 'passiveAtExposurePct') => (rs.reduce((a, r) => a * (1 + r[k]! / 100), 1) - 1) * 100;
      return { regime: g, years: rs.map((r) => r.year), returnPct: r2(comp('returnPct')), buyHoldPct: r2(comp('buyHoldPct')), passiveAtExposurePct: r2(comp('passiveAtExposurePct')) };
    }).filter(Boolean) as any[];
    const n = counted.length || 1;
    let score = 7.5 * clamp01((positive / n - 0.3) / 0.45) + 7.5 * clamp01((withEdge / n - 0.2) / 0.4);
    if (bestShare != null && bestShare > 0.7) score *= 0.6;
    if (top2Edge != null && top2Edge > 0.8 && counted.length >= 4) score *= 0.6;
    if (counted.length < 2) score = Math.min(score, 7.5);
    const parts: string[] = [`${positive} of ${counted.length} years were profitable and ${withEdge} beat buy & hold at the same exposure`];
    if (top2Edge != null && top2Edge > 0.6 && counted.length >= 4) parts.push(`${Math.min(100, Math.round(top2Edge * 100))} % of the edge comes from ${edgeYears.join(' and ')}`);
    else if (best && bestShare != null && bestShare > 0.5) parts.push(`${best.year} alone made ${Math.round(bestShare * 100)} % of the growth (without it: ${pct(withoutBest)})`);
    const bull = regimes.find((g) => g.regime === 'bull');
    if (bull && bull.returnPct < bull.buyHoldPct) parts.push(`in bull years it made ${pct(bull.returnPct)} vs ${pct(bull.buyHoldPct)} buy & hold`);
    const bear = regimes.find((g) => g.regime === 'bear');
    if (bear && bear.returnPct < 0) parts.push(`in bear years it lost ${Math.round(-bear.returnPct)} % (buy & hold ${pct(bear.buyHoldPct)})`);
    checks.push({
      id: 'years', title: 'Years and market regimes', score, max: 15, status: counted.length < 2 ? 'warn' : statusOf(score, 15), summary: parts.join('; ') + '.',
      details: { years: rows, regimes, bestYearShareOfGrowth: r2(bestShare), returnWithoutBestYearPct: r2(withoutBest), edgeShareOfTop2Years: r2(top2Edge) },
    });
  }

  // ---------------------------------------------------------------- 2. costs
  if ('error' in stress) {
    checks.push({ id: 'costs', title: 'Higher costs', score: 0, max: 10, status: 'skipped', summary: `Could not run the cost stress test (${stress.error}).`, details: null });
  } else {
    const sRet = stress.netPct;
    const keep = baseRet > 0 ? sRet / baseRet : 0;
    const score = sRet <= 0 ? 0 : 10 * clamp01(keep / 0.5 > 1 ? 1 : keep / 0.5);
    checks.push({
      id: 'costs', title: 'Higher costs', score, max: 10, status: statusOf(score, 10),
      summary: sRet > 0 ? `With double fees and realistic slippage it still makes ${pct(sRet)} (${Math.round(keep * 100)} % of the base return).` : `With double fees and realistic slippage it loses money (${pct(sRet)}).`,
      details: { base: { commission_type: commType, commission_value: comm, slippageTicks: slip }, stressed: { commission_value: stressComm, slippageTicks: stressSlip, returnPct: r2(sRet), commissionPaid: stress.x.commission, maxDrawdownPct: stress.x.maxDrawdownPct } },
    });
  }

  // ---------------------------------------------------------------- 3. parameter plateau
  {
    const rows = neighbours.map((n, i) => {
      const r = nbRes[i];
      const { set, ...row } = n;
      return 'error' in r ? { ...row, error: r.error } : { ...row, returnPct: r2(r.netPct), trades: r.x.totalTrades, maxDrawdownPct: r.x.maxDrawdownPct };
    });
    const ok = rows.filter((r: any) => r.returnPct != null) as any[];
    if (!ok.length) {
      checks.push({ id: 'parameters', title: 'Nearby parameters', score: numeric.length ? 0 : 10, max: 20, status: numeric.length ? 'skipped' : 'warn', summary: numeric.length ? 'Could not run the nearby parameters.' : 'The script has no numeric inputs to move, so parameter sensitivity could not be measured.', details: { neighbours: rows } });
    } else {
      const prof = ok.filter((r) => r.returnPct > 0).length / ok.length;
      const keep = baseRet > 0 ? ok.filter((r) => r.returnPct >= baseRet * 0.5).length / ok.length : 0;
      const score = 20 * (0.5 * clamp01(prof / 0.75) + 0.5 * clamp01(keep / 0.5));
      const worst = ok.reduce((a, b) => (b.returnPct < a.returnPct ? b : a));
      const losers = ok.filter((r) => r.returnPct <= 0).length;
      checks.push({
        id: 'parameters', title: 'Nearby parameters', score, max: 20, status: statusOf(score, 20),
        summary: losers
          ? `${losers} of ${ok.length} nearby settings lose money (worst: ${worst.input === 'all together' ? worst.value : `${worst.input} ${worst.value}`} → ${pct(worst.returnPct)}), so the result depends on the exact values.`
          : keep >= 0.5
            ? `All ${ok.length} nearby settings are profitable; ${Math.round(keep * 100)} % keep at least half of the base return.`
            : `All ${ok.length} nearby settings stay profitable, but only ${Math.round(keep * 100)} % keep half of the return (worst: ${worst.input === 'all together' ? worst.value : `${worst.input} ${worst.value}`} → ${pct(worst.returnPct)} vs ${pct(baseRet)}).`,
        details: { inputsTested: [...new Set(ok.map((r) => r.input).filter((x) => x !== 'all together'))], profitableShare: r2(prof), keepHalfShare: r2(keep), neighbours: rows },
      });
    }
  }

  // ---------------------------------------------------------------- 4. other symbols
  {
    const rows = peerIds.map((id, i) => {
      const r = peerRes[i];
      return 'error' in r ? { symbol: id, error: r.error } : { symbol: id, from: r.x.period.from, returnPct: r2(r.netPct), buyHoldPct: r2(r.bh), passiveAtExposurePct: r2((r.bh * r.x.exposurePct) / 100), trades: r.x.totalTrades, maxDrawdownPct: r.x.maxDrawdownPct };
    });
    const ok = rows.filter((r: any) => r.returnPct != null) as any[];
    if (!ok.length) {
      checks.push({ id: 'symbols', title: 'Other markets', score: 0, max: 15, status: 'skipped', summary: 'Could not run the strategy on other markets.', details: { symbols: rows } });
    } else {
      const prof = ok.filter((r) => r.returnPct > 0);
      const beat = ok.filter((r) => r.returnPct > r.passiveAtExposurePct).length;
      let score = 7.5 * clamp01((prof.length / ok.length - 0.2) / 0.6) + 7.5 * clamp01((beat / ok.length - 0.2) / 0.5);
      if (prof.length < 3) score = Math.min(score, 7);
      const losers = ok.filter((r) => r.returnPct <= 0).map((r) => `${resolveSymbol(r.symbol)?.ticker ?? r.symbol} ${pct(r.returnPct)}`);
      checks.push({
        id: 'symbols', title: 'Other markets', score, max: 15, status: statusOf(score, 15),
        summary: `Profitable on ${prof.length} of ${ok.length} other markets${losers.length ? ` (loses on ${losers.slice(0, 3).join(', ')})` : ''}; beats exposure-matched buy & hold on ${beat}.`,
        details: { symbols: rows },
      });
    }
  }

  // ---------------------------------------------------------------- 5. benchmarks
  {
    const passive = (bhPct * exposure) / 100;
    const st = curveStats(daily.map((d) => d[0]), daily.map((d) => d[1]));
    const bh = curveStats(daily.map((d) => d[0]), daily.map((d) => d[2]));
    const beatsBill = tbill ? baseRet > tbill.returnPct : null;
    const beatsPassive = baseRet > passive;
    const beatsBh = baseRet > bhPct || ((st?.sharpe ?? -Infinity) > (bh?.sharpe ?? Infinity) && baseRet > 0);
    const score = (beatsBill == null ? (baseRet > 0 ? 2 : 0) : beatsBill ? 4 : 0) + (beatsPassive ? 3 : 0) + (beatsBh ? 3 : 0);
    const parts = [`${pct(baseRet)} vs buy & hold ${pct(bhPct)}`, `exposure-matched buy & hold ${pct(passive)}`];
    if (tbill) parts.push(`T-bills ${pct(tbill.returnPct)}`);
    checks.push({
      id: 'benchmark', title: 'Benchmarks', score, max: 10, status: statusOf(score, 10),
      summary: `${beatsBill === false ? 'Does not even beat cash in T-bills: ' : ''}${parts.join(', ')}${!beatsBh ? '; buy & hold was better in return and risk-adjusted terms' : ''}.`,
      details: {
        strategy: { returnPct: r2(baseRet), ...st, exposurePct: exposure }, buyHold: { returnPct: r2(bhPct), ...bh },
        passiveAtExposurePct: r2(passive), tbills: tbill ? { returnPct: r2(tbill.returnPct), avgRatePct: r2(tbill.avgRatePct), source: 'FRED DTB3' } : null,
      },
    });
  }

  // ---------------------------------------------------------------- 6. concentration
  {
    // each closed trade as a return on the equity it was opened with, then compounded without the best ones
    const byExit = [...closed].sort((a: any, b: any) => a.exitTime - b.exitTime);
    const byEntry = [...closed].sort((a: any, b: any) => a.entryTime - b.entryTime);
    const rets: number[] = [];
    let j = 0, realized = 0;
    for (const t of byEntry) {
      while (j < byExit.length && byExit[j].exitTime <= t.entryTime) realized += byExit[j++].pnl;
      const eq = ic + realized;
      rets.push(eq > 0 ? t.pnl / eq : 0);
    }
    const pnls = rets.sort((a, b) => b - a);
    const k = Math.ceil(pnls.length * 0.1);
    const withoutTop = (pnls.slice(k).reduce((a, r) => a * (1 + r), 1) - 1) * 100;
    const months = rep.monthly ?? [];
    const bestM = months.length ? months.reduce((a: any, b: any) => (b.ret > a.ret ? b : a)) : null;
    const g = rep.finalEquity / ic;
    const withoutBestMonth = bestM ? (g / (1 + bestM.ret) - 1) * 100 : null;
    const score = (pnls.length ? (withoutTop > 0 ? 5 : 0) : 0) + (withoutBestMonth != null && withoutBestMonth > 0 ? 5 : 0);
    const name = bestM ? `${new Date(Date.UTC(bestM.y, bestM.m)).toLocaleString('en-US', { month: 'short', timeZone: 'UTC' })} ${bestM.y}` : '';
    checks.push({
      id: 'concentration', title: 'Profit concentration', score, max: 10, status: statusOf(score, 10),
      summary: `Without its best ${k} trade${k === 1 ? '' : 's'} (top 10 %) it would make ${pct(withoutTop)}; without its best month (${name}, ${pct(bestM ? bestM.ret * 100 : null)}) it is ${pct(withoutBestMonth)}.`,
      details: { closedTrades: pnls.length, topTrades: k, topTradesAvgReturnPct: r2(k ? (pnls.slice(0, k).reduce((a, b) => a + b, 0) / k) * 100 : null), returnWithoutTopTradesPct: r2(withoutTop), bestMonth: bestM ? { year: bestM.y, month: bestM.m + 1, returnPct: r2(bestM.ret * 100) } : null, returnWithoutBestMonthPct: r2(withoutBestMonth) },
    });
  }

  // ---------------------------------------------------------------- 7. development / reserve
  if ('error' in dev || 'error' in res) {
    checks.push({ id: 'holdout', title: 'Development vs reserve', score: 0, max: 10, status: 'skipped', summary: `Could not run the split (${(dev as any).error ?? (res as any).error}).`, details: null });
  } else {
    const pxAt = (t: number) => { let px = daily[0][2]; for (const d of daily) { if (d[0] > t) break; px = d[2]; } return px; };
    const resBh = ((lastClose - pxAt(cut)) / pxAt(cut)) * 100;
    const resPassive = (resBh * res.x.exposurePct) / 100;
    const resRet = res.netPct, devRet = dev.netPct;
    const score = (resRet > 0 ? 5 : 0) + (resRet > resPassive ? 3 : 0) + ((res.x.sharpe ?? -9) >= 0.5 * (dev.x.sharpe ?? 0) && resRet > 0 ? 2 : 0);
    const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
    checks.push({
      id: 'holdout', title: 'Development vs reserve', score, max: 10, status: statusOf(score, 10),
      summary: `Reserve ${iso(cut)} → ${iso(endT)}: ${pct(resRet)} (buy & hold ${pct(resBh)}, exposure-matched ${pct(resPassive)}); development: ${pct(devRet)}.`,
      details: {
        split: iso(cut), holdoutPct: Math.round(holdout * 100),
        development: { from: dev.x.period.from, to: dev.x.period.to, returnPct: r2(devRet), sharpe: dev.x.sharpe, trades: dev.x.totalTrades, maxDrawdownPct: dev.x.maxDrawdownPct },
        reserve: { from: res.x.period.from, to: res.x.period.to, returnPct: r2(resRet), sharpe: res.x.sharpe, trades: res.x.totalTrades, maxDrawdownPct: res.x.maxDrawdownPct, buyHoldPct: r2(resBh), passiveAtExposurePct: r2(resPassive) },
        note: 'Only a real out-of-sample test if the reserve period was not used while designing or tuning the strategy. Indicators warm up inside each part.',
      },
    });
  }

  // ---------------------------------------------------------------- 8. trials and deflated Sharpe
  const counted = countTrials(ws, p.source);
  const declared = Math.max(0, Math.round(Number(p.trials ?? 0)) || 0);
  const trials = Math.max(1, counted, declared);
  {
    const rets: number[] = [];
    for (let i = 1; i < daily.length; i++) rets.push(daily[i - 1][1] > 0 ? daily[i][1] / daily[i - 1][1] - 1 : 0);
    const d = deflatedSharpe(rets, trials);
    const src = declared >= counted && declared > 0 ? 'declared' : counted > 0 ? 'workspace' : 'unknown';
    if (!d) {
      checks.push({ id: 'deflatedSharpe', title: 'Luck vs skill (deflated Sharpe)', score: 0, max: 10, status: 'skipped', summary: 'Not enough daily returns to compute the deflated Sharpe ratio.', details: { trials, trialsSource: src } });
    } else {
      const score = 10 * clamp01((d.probability - 0.5) / 0.45);
      const who = src === 'unknown' ? ' (assumes this is the only variant you tried: pass trials or a workspace key)' : '';
      checks.push({
        id: 'deflatedSharpe', title: 'Luck vs skill (deflated Sharpe)', score, max: 10, status: statusOf(score, 10),
        summary: `After ${trials} variant${trials === 1 ? '' : 's'} tried${who}, the chance that the edge is real is ${Math.round(d.probability * 100)} % (Sharpe ${d.sharpeAnnual.toFixed(2)} vs ${d.expectedMaxSharpeAnnual.toFixed(2)} expected from luck; 95 % needed).`,
        details: { probability: r2(d.probability * 100), sharpeAnnual: r2(d.sharpeAnnual), expectedMaxSharpeAnnual: r2(d.expectedMaxSharpeAnnual), sharpeMinusExpectedMax: r2(d.sharpeAnnual - d.expectedMaxSharpeAnnual), skew: r2(d.skew), kurtosis: r2(d.kurtosis), days: d.days, trials, trialsCounted: counted, trialsDeclared: declared || undefined, trialsSource: src },
      });
    }
  }

  // ---------------------------------------------------------------- score and verdict
  let score = checks.reduce((a, c) => a + c.score, 0);
  const caps: string[] = [];
  const capIds: string[] = [];
  const dsr = checks.find((c) => c.id === 'deflatedSharpe')?.details?.probability;
  if (baseRet <= 0) { score = Math.min(score, 25); caps.push('The strategy loses money over the period.'); }
  if (closed.length < 30) { score = Math.min(score, 60); caps.push(`Only ${closed.length} closed trades: too few to tell skill from luck.`); }
  const dsrD = checks.find((c) => c.id === 'deflatedSharpe')?.details;
  if (dsr != null && dsr < 20) { score = Math.min(score, 44); capIds.push('deflatedSharpe'); caps.push(`After ${dsrD.trials} variants tried, a Sharpe of ${dsrD.sharpeAnnual} is below the ${dsrD.expectedMaxSharpeAnnual} that luck alone would likely produce: probably a lucky pick (${Math.round(dsr)} % chance the edge is real).`); }
  else if (dsr != null && dsr < 50) { score = Math.min(score, 60); capIds.push('deflatedSharpe'); caps.push(`After ${dsrD.trials} variant${dsrD.trials === 1 ? '' : 's'} tried, only a ${Math.round(dsr)} % chance that the edge is real (Sharpe ${dsrD.sharpeAnnual} vs ${dsrD.expectedMaxSharpeAnnual} expected from luck).`); }
  const conc = checks.find((c) => c.id === 'concentration')?.details;
  if (conc?.returnWithoutTopTradesPct != null && conc.returnWithoutTopTradesPct <= 0 && baseRet > 0) { score = Math.min(score, 69); capIds.push('concentration'); caps.push(`The profit depends on a handful of trades: without the best ${conc.topTrades} (top 10 %) it would make ${pct(conc.returnWithoutTopTradesPct)}.`); }
  const yrs = checks.find((c) => c.id === 'years')?.details;
  const yc = (yrs?.years ?? []).filter((y: any) => y.counted);
  if (yc.length >= 4 && yc.filter((y: any) => y.edgePct > 0).length * 2 < yc.length && (yrs.edgeShareOfTop2Years ?? 0) > 0.8) { score = Math.min(score, 69); capIds.push('years'); caps.push(`The edge over buy & hold comes from a few years: only ${yc.filter((y: any) => y.edgePct > 0).length} of ${yc.length} years beat buy & hold at the same exposure.`); }
  score = Math.round(score);
  const verdict = baseRet <= 0 ? 'not_profitable' : score >= 70 ? 'reliable' : score >= 45 ? 'doubtful' : 'likely_overfit';
  const label = { reliable: 'Reliable', doubtful: 'Doubtful', likely_overfit: 'Likely overfit', not_profitable: 'Not profitable' }[verdict];
  const ranked = [...checks].sort((a, b) => (b.max - b.score) - (a.max - a.score));
  const capped = new Set(capIds);
  const reasons = [...caps, ...ranked.filter((c) => (c.status === 'fail' || c.status === 'warn') && !capped.has(c.id)).map((c) => c.summary)].slice(0, 6);
  const strengths = checks.filter((c) => c.status === 'pass').map((c) => c.summary);

  return {
    symbol: sym.id, timeframe: tfKey(p.timeframe), title: base.r.title,
    period: { from: base.x.period.from, to: base.x.period.to, bars: base.x.period.bars },
    score, verdict, label,
    headline: `${label} (${score}/100): ${reasons[0] ?? strengths[0] ?? ''}`,
    reasons, strengths,
    base: {
      returnPct: r2(baseRet), fundingPnl: base.fundingPnl, buyHoldPct: r2(bhPct), exposurePct: exposure, maxDrawdownPct: base.x.maxDrawdownPct,
      sharpe: base.x.sharpe, profitFactor: base.x.profitFactor, trades: base.x.totalTrades, closedTrades: closed.length, winRatePct: base.x.winRatePct,
    },
    trials: { used: trials, counted, declared: declared || undefined, note: ws ? 'Counted: distinct variants (code, inputs, properties, symbol, timeframe) of this strategy title run with your workspace key.' : 'No workspace key: variants are not counted. Pass trials, or send X-Workspace-Key on every backtest so they are.' },
    checks: checks.map((c) => ({ ...c, score: Math.round(c.score * 10) / 10 })),
    runs: 1 + tasks.length, ms: Date.now() - t0,
    timedOut: results.some((r: any) => r && 'error' in r && /time budget/.test(r.error)) || undefined,
    method: METHOD,
  };
}
