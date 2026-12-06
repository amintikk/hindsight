// Operations shared by the REST API and the MCP server.

import { Indicator } from 'pinets';
import { summarize } from '../shared/report.ts';
import { EXAMPLES } from '../shared/examples.ts';
import { tfKey } from '../shared/timeframes.ts';
import { CandleError, getCandles } from './candles.ts';
import { runScript } from './engine/pool.ts';
import { optimize, type OptimizeParams } from './engine/optimize.ts';
import { resolveSymbol, searchSymbols } from './universe.ts';
import { config } from './config.ts';
import { recordTrials } from './trials.ts';

export function parseTime(v: unknown): number | undefined {
  if (v == null || v === '') return undefined;
  if (typeof v === 'number') return v < 1e11 ? v * 1000 : v; // seconds or ms
  const s = String(v).trim();
  if (/^\d+$/.test(s)) { const n = Number(s); return n < 1e11 ? n * 1000 : n; }
  const t = Date.parse(s);
  if (Number.isNaN(t)) throw new Error(`Invalid date "${s}" (use ISO 8601 or epoch ms)`);
  return t;
}

export function symbols(q: string, limit = 20, exchange?: string, type?: string, delisted?: boolean) {
  return searchSymbols(q ?? '', { limit, exchange, type, delisted });
}

export function symbolOrThrow(id: string) {
  const s = resolveSymbol(id);
  if (!s) throw new CandleError('unknown_symbol', `Unknown symbol "${id}". Search first with search_symbols / GET /api/v1/symbols?q=`);
  return s;
}

export async function candles(p: { symbol: string; timeframe: string; from?: unknown; to?: unknown; limit?: number }) {
  const sym = symbolOrThrow(p.symbol);
  const r = await getCandles(sym, p.timeframe, { from: parseTime(p.from), to: parseTime(p.to), limit: p.limit });
  return {
    symbol: sym.id,
    timeframe: r.tf,
    firstAvailable: r.genesis,
    complete: r.complete,
    next: r.next,
    count: r.bars.length,
    columns: ['time', 'open', 'high', 'low', 'close', 'volume'],
    bars: r.bars.map((b) => [b.t, b.o, b.h, b.l, b.c, b.v]),
  };
}

export interface BacktestInput {
  source: string; symbol: string; timeframe: string; from?: unknown; to?: unknown;
  inputs?: Record<string, unknown>; properties?: Record<string, unknown>;
  includeTrades?: boolean; includeCurve?: boolean; detail?: 'summary' | 'full';
}

export async function backtest(p: BacktestInput, ws: string | null = null) {
  const full = p.detail === 'full';
  const perp = resolveSymbol(p.symbol)?.exchange === 'BINANCE_FUTURES';
  const wantTrades = p.includeTrades ?? full;
  const r = await runScript({
    source: p.source, symbol: p.symbol, timeframe: p.timeframe, from: parseTime(p.from), to: parseTime(p.to),
    inputs: p.inputs, properties: p.properties, includeTrades: wantTrades || perp, includeCurve: p.includeCurve ?? full,
  });
  if (r.kind !== 'strategy' || !r.report) {
    return { ...base(r), note: 'This is an indicator() script: use run_indicator, or declare strategy() to backtest.' };
  }
  recordTrials(ws, [{ source: p.source, symbol: r.symbol, timeframe: r.timeframe, inputs: p.inputs, properties: p.properties }]);
  const summary = summarize(r.report);
  const f = perp ? await fundingForTrades(r.symbol, r.trades, r.to) : null;
  return {
    ...base(r),
    summary,
    funding: f ? {
      ...f, netProfitAfterFunding: Math.round((summary.netProfit + f.fundingPnl) * 100) / 100,
      netProfitAfterFundingPct: Math.round((summary.netProfitPct + (f.fundingPnl / summary.initialCapital) * 100) * 100) / 100,
      note: 'Real Binance funding over the open trades (the broker emulator, like TradingView, does not charge it). Not compounded into the equity curve.',
    } : undefined,
    report: full ? { ...r.report, daily: undefined } : undefined,
    trades: wantTrades ? r.trades ?? undefined : undefined,
  };
}

export async function indicator(p: { source: string; symbol: string; timeframe: string; from?: unknown; to?: unknown; inputs?: Record<string, unknown>; tail?: number }) {
  const tail = Math.max(1, Math.min(p.tail ?? 200, 5000));
  const r = await runScript({ source: p.source, symbol: p.symbol, timeframe: p.timeframe, from: parseTime(p.from), to: parseTime(p.to), inputs: p.inputs, plotTail: tail });
  return { ...base(r), plots: r.plots, summary: r.report ? summarize(r.report) : undefined };
}

function base(r: any) {
  return {
    symbol: r.symbol, timeframe: r.timeframe, kind: r.kind, title: r.title,
    period: { from: r.from ? new Date(r.from).toISOString() : null, to: r.to ? new Date(r.to).toISOString() : null, bars: r.bars },
    truncated: r.truncated || undefined, engineMs: r.ms, inputs: r.inputs, plots: r.plotNames, warnings: r.warnings?.length ? r.warnings : undefined,
  };
}

export async function runOptimize(p: Omit<OptimizeParams, 'from' | 'to'> & { from?: unknown; to?: unknown }, ws: string | null = null) {
  const { tested, ...out } = await optimize({ ...p, from: parseTime(p.from), to: parseTime(p.to) });
  const sym = resolveSymbol(p.symbol);
  if (sym) recordTrials(ws, tested.map((inputs) => ({ source: p.source, symbol: sym.id, timeframe: tfKey(p.timeframe), inputs: { ...p.fixedInputs, ...inputs }, properties: p.properties })));
  return out;
}

function safeProp(ind: any, name: string) { try { return ind.prop?.[name] ?? null; } catch { return null; } }

export function validate(source: string) {
  try {
    const ind = new Indicator(source);
    ind.prepare();
    const props = ind.getPropsMeta().filter((x: any) => x.mutable).map((x: any) => ({ name: x.name, type: x.type, default: x.defval, value: safeProp(ind, x.name) }));
    return { ok: true, declaration: ind.getDeclarationType(), inputs: ind.getInputsMeta(), properties: props };
  } catch (e: any) {
    const msg = String(e?.message ?? e);
    const m = /at (\d+):(\d+)/.exec(msg);
    return { ok: false, error: msg, line: m ? Number(m[1]) : undefined, column: m ? Number(m[2]) : undefined };
  }
}

export function examples() { return EXAMPLES.map(({ source, ...rest }) => rest); }
export function example(id: string) { return EXAMPLES.find((e) => e.id === id); }

export const TIMEFRAMES_HELP = 'Minutes as a number ("1","5","15","60","240") or "1D","1W","1M"; aliases 1h, 4h, 1d accepted. Any multiple works (e.g. "45", "2D"); non-native ones are aggregated from finer real bars.';

export const LIMITS = () => ({
  maxBacktestBars: config.maxBacktestBars,
  maxCandlesPerRequest: config.maxCandlesPerRequest,
  maxOptimizeRuns: config.maxOptimizeRuns,
  engineTimeoutSeconds: config.engineTimeoutMs / 1000,
});

export function canonicalTf(tf: string) { return tfKey(tf); }

// ---------------------------------------------------------------- perpetual funding

const DAY = 86_400_000;

/**
 * Real Binance funding paid/received by the trades of a perpetual backtest (the broker emulator does not
 * charge it). Each funding event while a trade is open costs side x qty x price x rate; price = the perp's
 * 8h close at the event. Not compounded into the equity curve.
 */
export async function fundingForTrades(symbolId: string, trades: any[] | null | undefined, lastBarTime: number) {
  const sym = resolveSymbol(symbolId);
  if (!sym || sym.exchange !== 'BINANCE_FUTURES' || !trades?.length) return null;
  const fsym = resolveSymbol(`BINANCE:${sym.ticker}_FUNDING`);
  if (!fsym) return null;
  const start = Math.min(...trades.map((t) => t.entryTime));
  const end = Math.max(...trades.map((t) => (t.open || t.exitTime == null ? lastBarTime : t.exitTime)));
  const [ev, px] = await Promise.all([
    getCandles(fsym, '60', { from: start, to: end }, { maxBars: 500_000 }),
    getCandles(sym, '480', { from: start - DAY, to: end }, { maxBars: 500_000 }),
  ]);
  const pBars = px.bars;
  let j = 0;
  const priceAt = (t: number) => { while (j + 1 < pBars.length && pBars[j + 1].t <= t) j++; return pBars[j]?.c ?? 0; };
  let pnl = 0, events = 0;
  const sorted = [...trades].sort((a, b) => a.entryTime - b.entryTime);
  for (const e of ev.bars) {
    const price = priceAt(e.t);
    for (const t of sorted) {
      if (t.entryTime >= e.t) break;
      const exit = t.open || t.exitTime == null ? Infinity : t.exitTime;
      if (e.t >= exit) continue;
      const sign = t.side === 'long' ? 1 : -1;
      pnl -= sign * Math.abs(t.qty) * price * (e.c / 100);
      events++;
    }
  }
  return { fundingPnl: Math.round(pnl * 100) / 100, fundingEvents: events };
}

// ---------------------------------------------------------------- robustness matrix

export interface MatrixInput {
  source: string; symbols: string[]; timeframe: string;
  periods?: { from?: unknown; to?: unknown; label?: string }[];
  from?: unknown; to?: unknown;
  inputs?: Record<string, unknown>; properties?: Record<string, unknown>;
  costMultipliers?: number[];
  portfolio?: boolean;
}

const MATRIX_MAX_RUNS = 48;
const median = (xs: number[]) => { if (!xs.length) return null; const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const r2 = (x: number | null | undefined) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 100) / 100);

/** Metrics of a daily value series (start value 1). */
export function curveStats(t: number[], v: number[]) {
  const n = v.length;
  if (n < 2) return null;
  let peak = v[0], maxDd = 0;
  const rets: number[] = [];
  for (let i = 0; i < n; i++) {
    if (v[i] > peak) peak = v[i];
    maxDd = Math.max(maxDd, peak > 0 ? 1 - v[i] / peak : 0);
    if (i) rets.push(v[i - 1] > 0 ? v[i] / v[i - 1] - 1 : 0);
  }
  const years = (t[n - 1] - t[0]) / (365.25 * DAY);
  const total = v[n - 1] / v[0] - 1;
  const cagr = years > 0 && v[n - 1] > 0 ? Math.pow(v[n - 1] / v[0], 1 / years) - 1 : null;
  const m = mean(rets) ?? 0;
  const sd = Math.sqrt(rets.reduce((a, r) => a + (r - m) ** 2, 0) / Math.max(1, rets.length - 1));
  return {
    returnPct: r2(total * 100), cagrPct: r2(cagr == null ? null : cagr * 100), maxDrawdownPct: r2(maxDd * 100),
    calmar: cagr != null && maxDd > 0 ? r2(cagr / maxDd) : null, sharpe: sd > 0 ? r2((m / sd) * Math.sqrt(365)) : null,
  };
}

/** Same script on symbols x periods x cost scenarios, with an aggregate verdict per cost scenario. */
export async function backtestMatrix(p: MatrixInput, ws: string | null = null) {
  const symbols = [...new Set((p.symbols ?? []).map(String))];
  if (!symbols.length) throw Object.assign(new Error('symbols must list at least one symbol'), { statusCode: 400 });
  symbols.forEach(symbolOrThrow);
  const periods = p.periods?.length ? p.periods : [{ from: p.from, to: p.to }];
  const mults = p.costMultipliers?.length ? [...new Set(p.costMultipliers.map(Number))] : [1];
  if (mults.some((m) => !(m >= 0 && m <= 10))) throw Object.assign(new Error('costMultipliers must be between 0 and 10'), { statusCode: 400 });
  const total = symbols.length * periods.length * mults.length;
  if (total > MATRIX_MAX_RUNS) throw Object.assign(new Error(`symbols x periods x costMultipliers = ${total} runs; the limit is ${MATRIX_MAX_RUNS}`), { statusCode: 400 });

  const v = validate(p.source);
  if (!v.ok) throw Object.assign(new Error(`Pine error: ${v.error}`), { statusCode: 400 });
  const prop = (n: string) => Number(p.properties?.[n] ?? (v as any).properties?.find((x: any) => x.name === n)?.value ?? 0);
  const baseCommission = prop('commission_value');
  const baseSlippage = prop('slippage');
  const anyPerp = symbols.some((s) => symbolOrThrow(s).exchange === 'BINANCE_FUTURES');

  const t0 = Date.now();
  const deadline = t0 + 85_000;
  let timedOut = false;
  const curves = new Map<string, { curve: [number, number, number, number][]; capital: number; exposure: number }>();
  const jobs = mults.flatMap((m) => periods.flatMap((per, pi) => symbols.map((s) => ({ m, per, pi, s }))));
  const rows = await Promise.all(jobs.map(async ({ m, per, pi, s }) => {
    const row: any = { symbol: s, period: per.label ?? `#${pi + 1}`, costMultiplier: m };
    if (Date.now() > deadline) { timedOut = true; return { ...row, error: 'skipped: time budget exhausted' }; }
    try {
      const sym = symbolOrThrow(s);
      const perp = sym.exchange === 'BINANCE_FUTURES';
      const r = await runScript({
        source: p.source, symbol: s, timeframe: p.timeframe, from: parseTime(per.from), to: parseTime(per.to), inputs: p.inputs,
        properties: { ...p.properties, commission_value: baseCommission * m, slippage: Math.round(baseSlippage * m) },
        includeTrades: perp, includeCurve: !!p.portfolio,
      });
      if (r.kind !== 'strategy' || !r.report) return { ...row, error: 'not a strategy() script' };
      const x = summarize(r.report);
      // Period buy & hold (first open -> last close). The report's buyHoldReturnPct follows TradingView and starts at the first entry.
      const [first, last] = await Promise.all([
        getCandles(sym, p.timeframe, { from: r.from, limit: 1 }),
        getCandles(sym, p.timeframe, { from: r.to, limit: 1 }),
      ]);
      const o = first.bars[0]?.o, c = last.bars[0]?.c;
      const periodBH = o && c ? ((c - o) / o) * 100 : x.buyHoldReturnPct;
      const fund = perp ? await fundingForTrades(s, r.trades, r.to) : null;
      const netPct = fund ? x.netProfitPct + (fund.fundingPnl / x.initialCapital) * 100 : x.netProfitPct;
      if (p.portfolio && r.report.curve) curves.set(`${m}|${pi}|${s}`, { curve: r.report.curve, capital: x.initialCapital, exposure: x.exposurePct });
      return {
        ...row, from: x.period.from, to: x.period.to, bars: x.period.bars,
        netProfitPct: r2(netPct), netProfitBeforeFundingPct: fund ? x.netProfitPct : undefined, fundingPnl: fund?.fundingPnl,
        buyHoldReturnPct: r2(periodBH), buyHoldFromFirstEntryPct: x.buyHoldReturnPct, exposurePct: x.exposurePct,
        passiveAtExposurePct: r2((periodBH * x.exposurePct) / 100),
        maxDrawdownPct: x.maxDrawdownPct, profitFactor: x.profitFactor, sharpe: x.sharpe, cagrPct: x.cagrPct,
        trades: x.totalTrades, winRatePct: x.winRatePct, commission: x.commission,
      };
    } catch (e: any) { return { ...row, error: String(e?.message ?? e) }; }
  }));

  // trial counter: one variant per symbol at the base cost level (periods and cost stress are checks, not new variants)
  recordTrials(ws, symbols.filter((s) => rows.some((r: any) => r.symbol === s && r.error == null)).map((s) => ({ source: p.source, symbol: symbolOrThrow(s).id, timeframe: tfKey(p.timeframe), inputs: p.inputs, properties: p.properties })));

  const aggregate = mults.map((m) => {
    const ok = rows.filter((r: any) => r.costMultiplier === m && r.error == null) as any[];
    const ret = ok.map((r) => r.netProfitPct);
    return {
      costMultiplier: m, commission_value: baseCommission * m, slippage: Math.round(baseSlippage * m),
      runs: ok.length, failed: rows.filter((r: any) => r.costMultiplier === m).length - ok.length,
      profitableRuns: ok.filter((r) => r.netProfitPct > 0).length,
      beatPassiveAtExposure: ok.filter((r) => r.netProfitPct > r.passiveAtExposurePct).length,
      beatBuyHold: ok.filter((r) => r.netProfitPct > r.buyHoldReturnPct).length,
      meanReturnPct: r2(mean(ret)), medianReturnPct: r2(median(ret)), worstReturnPct: r2(ret.length ? Math.min(...ret) : null),
      meanBuyHoldPct: r2(mean(ok.map((r) => r.buyHoldReturnPct))), meanPassiveAtExposurePct: r2(mean(ok.map((r) => r.passiveAtExposurePct))),
      worstDrawdownPct: r2(ok.length ? Math.max(...ok.map((r) => r.maxDrawdownPct)) : null),
      totalTrades: ok.reduce((a, r) => a + r.trades, 0),
    };
  });

  let portfolio: any[] | undefined;
  if (p.portfolio) {
    portfolio = [];
    for (const m of mults) for (let pi = 0; pi < periods.length; pi++) {
      const sleeves = symbols.map((s) => ({ s, c: curves.get(`${m}|${pi}|${s}`) })).filter((x) => x.c?.curve.length);
      if (!sleeves.length) continue;
      const okRows = rows.filter((r: any) => r.costMultiplier === m && r.period === (periods[pi].label ?? `#${pi + 1}`) && r.error == null) as any[];
      const start = parseTime(periods[pi].from) ?? Math.min(...sleeves.map((x) => x.c!.curve[0][0]));
      const end = Math.max(...sleeves.map((x) => x.c!.curve[x.c!.curve.length - 1][0]));
      const t0d = Math.floor(start / DAY) * DAY;
      const days: number[] = [];
      for (let t = t0d; t <= end; t += DAY) days.push(t);
      // strategy: each sleeve gets 1/N of the capital at the start (idle cash until its data begins), no rebalancing
      const stratV = new Array(days.length).fill(0);
      const benchV = new Array(days.length).fill(0);
      for (const { s, c } of sleeves) {
        const cv = c!.curve;
        let k = -1;
        for (let i = 0; i < days.length; i++) {
          while (k + 1 < cv.length && cv[k + 1][0] <= days[i] + DAY - 1) k++;
          stratV[i] += (k < 0 ? 1 : cv[k][1] / c!.capital) / sleeves.length;
        }
        const daily = (await getCandles(symbolOrThrow(s), '1D', { from: Math.max(t0d, cv[0][0] - DAY), to: end }, { maxBars: 50_000 })).bars;
        const p0 = daily.find((b) => b.t >= Math.floor(cv[0][0] / DAY) * DAY)?.o ?? daily[0]?.o;
        let q = -1;
        for (let i = 0; i < days.length; i++) {
          while (q + 1 < daily.length && daily[q + 1].t <= days[i]) q++;
          const started = q >= 0 && daily[q].t >= Math.floor(cv[0][0] / DAY) * DAY;
          benchV[i] += (started && p0 ? daily[q].c / p0 : 1) / sleeves.length;
        }
      }
      // value 1 at the period start, then each day's close
      const tt = [t0d, ...days.map((d) => d + DAY)];
      const st = curveStats(tt, [1, ...stratV]), bh = curveStats(tt, [1, ...benchV]);
      const exposure = mean(okRows.map((r) => r.exposurePct)) ?? 0;
      portfolio.push({
        costMultiplier: m, period: periods[pi].label ?? `#${pi + 1}`, sleeves: sleeves.length,
        strategy: st, equalWeightBuyHold: bh, avgExposurePct: r2(exposure),
        passiveAtExposureReturnPct: r2(bh?.returnPct != null ? (bh.returnPct * exposure) / 100 : null),
        excessReturnPct: r2(st && bh ? st.returnPct! - bh.returnPct! : null),
        totalTrades: okRows.reduce((a, r) => a + r.trades, 0),
      });
    }
  }

  return {
    timeframe: tfKey(p.timeframe), runs: rows.length, ms: Date.now() - t0, timedOut: timedOut || undefined,
    note: 'Each row is an independent backtest starting with the script\'s initial capital (indicators warm up inside each period). buyHoldReturnPct = first open to last close of the period (buyHoldFromFirstEntryPct is TradingView\'s figure, from the first entry). passiveAtExposurePct = buyHoldReturnPct x exposure, a rough benchmark for "being in the market that often". Cost multipliers scale commission_value and slippage.' +
      (anyPerp ? ' Perpetual rows include real Binance funding in netProfitPct (fundingPnl; not compounded, not in portfolio curves).' : '') +
      (p.portfolio ? ' portfolio: equal capital per symbol at the period start (cash until a symbol has data), no rebalancing, daily marks; equalWeightBuyHold holds the same symbols from the same dates; sharpe annualised with 365 days.' : ''),
    aggregate, portfolio, rows,
  };
}
