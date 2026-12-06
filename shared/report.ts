// Strategy report shared by the server (agents/API) and the web app.
// Inputs are plain bars and round-trip trades; outputs are TradingView-style metrics,
// an equity/drawdown curve, monthly returns and per-side breakdowns.

import type { Bar, Trade } from './types.ts';

export interface SideStats {
  netProfit: number;
  netProfitPct: number;
  grossProfit: number;
  grossLoss: number;
  profitFactor: number | null;
  totalTrades: number;
  winning: number;
  losing: number;
  even: number;
  winRate: number | null;
  avgTrade: number | null;
  avgTradePct: number | null;
  avgWin: number | null;
  avgLoss: number | null;
  ratioAvgWinLoss: number | null;
  largestWin: number | null;
  largestLoss: number | null;
  maxConsecWins: number;
  maxConsecLosses: number;
  avgBarsInTrade: number | null;
  commission: number;
  expectancy: number | null;
}

export interface Report {
  initialCapital: number;
  finalEquity: number;
  openPnl: number;
  all: SideStats;
  long: SideStats;
  short: SideStats;
  maxDrawdown: number;
  maxDrawdownPct: number;
  maxRunup: number;
  maxRunupPct: number;
  buyHoldReturn: number;
  buyHoldReturnPct: number;
  sharpe: number | null;
  sortino: number | null;
  cagr: number | null;
  calmar: number | null;
  recoveryFactor: number | null;
  exposurePct: number;
  bars: number;
  from: number | null;
  to: number | null;
  /** Downsampled curves: [time, equity, drawdownPct, buyHoldEquity]. */
  curve: [number, number, number, number][];
  monthly: { y: number; m: number; ret: number }[];
  yearly: { y: number; ret: number }[];
  /** One point per UTC day: [day start, equity at the day's last close, that close, share of the day's bars in a position]. Server-side only when curves are requested. */
  daily?: [number, number, number, number][];
}

const RISK_FREE = 0.02; // TradingView default for Sharpe/Sortino

export function buildReport(bars: Bar[], trades: Trade[], initialCapital: number, maxPoints = 3000): Report {
  const closed = trades.filter((t) => !t.open && t.exitTime != null).sort((a, b) => a.exitTime! - b.exitTime!);
  const open = trades.filter((t) => t.open);
  const n = bars.length;
  const barMs = n > 1 ? medianStep(bars) : 86_400_000;

  // ---- equity per bar (close-based mark to market) ----
  const equity = new Float64Array(n);
  const inPos = new Uint8Array(n);
  let realized = 0;
  let ci = 0;
  // open intervals for mark-to-market, sorted by entry
  const all = [...trades].sort((a, b) => a.entryTime - b.entryTime);
  let ai = 0;
  const active: Trade[] = [];
  for (let i = 0; i < n; i++) {
    const b = bars[i];
    const barEnd = i + 1 < n ? bars[i + 1].t : b.t + barMs;
    while (ai < all.length && all[ai].entryTime < barEnd) active.push(all[ai++]);
    while (ci < closed.length && closed[ci].exitTime! < barEnd) realized += closed[ci++].pnl;
    let unreal = 0;
    for (let k = active.length - 1; k >= 0; k--) {
      const t = active[k];
      if (!t.open && t.exitTime! < barEnd) { active.splice(k, 1); continue; }
      const dir = t.side === 'long' ? 1 : -1;
      unreal += dir * t.qty * (b.c - t.entryPrice) - t.commission / 2;
    }
    if (active.length) inPos[i] = 1;
    equity[i] = initialCapital + realized + unreal;
  }

  // ---- drawdown / runup ----
  let peak = initialCapital, trough = initialCapital;
  let maxDd = 0, maxDdPct = 0, maxRu = 0, maxRuPct = 0;
  const ddPct = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const e = equity[i];
    if (e > peak) peak = e;
    const dd = peak - e;
    const ddp = peak > 0 ? dd / peak : 0;
    ddPct[i] = -ddp * 100;
    if (dd > maxDd) maxDd = dd;
    if (ddp > maxDdPct) maxDdPct = ddp;
    if (e < trough) trough = e;
    const ru = e - trough;
    const rup = trough > 0 ? ru / trough : 0;
    if (ru > maxRu) maxRu = ru;
    if (rup > maxRuPct) maxRuPct = rup;
  }

  // ---- buy & hold ----
  const firstEntry = all.length ? all[0].entryTime : null;
  const startIdx = firstEntry != null ? Math.max(0, lowerBound(bars, firstEntry)) : 0;
  const p0 = n ? bars[startIdx]?.o ?? bars[0].o : 0;
  const pN = n ? bars[n - 1].c : 0;
  const bhPct = p0 > 0 ? (pN - p0) / p0 : 0;
  const bh = new Float64Array(n);
  for (let i = 0; i < n; i++) bh[i] = i < startIdx || p0 <= 0 ? initialCapital : initialCapital * (bars[i].c / p0);

  // ---- monthly / yearly returns ----
  const monthly: { y: number; m: number; ret: number }[] = [];
  const yearly: { y: number; ret: number }[] = [];
  if (n) {
    let prevM = initialCapital, prevY = initialCapital;
    let curM = monthKey(bars[0].t), curY = new Date(bars[0].t).getUTCFullYear();
    for (let i = 0; i < n; i++) {
      const mk = monthKey(bars[i].t);
      const yk = new Date(bars[i].t).getUTCFullYear();
      if (mk !== curM) {
        const e = equity[i - 1];
        monthly.push({ y: Math.floor(curM / 12), m: curM % 12, ret: prevM ? (e - prevM) / prevM : 0 });
        prevM = e; curM = mk;
      }
      if (yk !== curY) {
        const e = equity[i - 1];
        yearly.push({ y: curY, ret: prevY ? (e - prevY) / prevY : 0 });
        prevY = e; curY = yk;
      }
    }
    const e = equity[n - 1];
    monthly.push({ y: Math.floor(curM / 12), m: curM % 12, ret: prevM ? (e - prevM) / prevM : 0 });
    yearly.push({ y: curY, ret: prevY ? (e - prevY) / prevY : 0 });
  }

  // ---- daily marks (robustness checks, deflated Sharpe) ----
  const daily: [number, number, number, number][] = [];
  let dayBars = 0, dayIn = 0;
  for (let i = 0; i < n; i++) {
    const d = Math.floor(bars[i].t / 86_400_000) * 86_400_000;
    const last = daily[daily.length - 1];
    if (last && last[0] === d) { dayBars++; dayIn += inPos[i]; last[1] = equity[i]; last[2] = bars[i].c; last[3] = dayIn / dayBars; }
    else { dayBars = 1; dayIn = inPos[i]; daily.push([d, equity[i], bars[i].c, inPos[i]]); }
  }

  // ---- risk ratios on monthly returns (TradingView method) ----
  let sharpe: number | null = null, sortino: number | null = null;
  if (monthly.length >= 2) {
    const r = monthly.map((x) => x.ret);
    const rf = RISK_FREE / 12;
    const mean = r.reduce((a, b) => a + b, 0) / r.length;
    const sd = Math.sqrt(r.reduce((a, b) => a + (b - mean) ** 2, 0) / r.length);
    const dd = Math.sqrt(r.reduce((a, b) => a + Math.min(0, b - rf) ** 2, 0) / r.length);
    sharpe = sd > 0 ? (mean - rf) / sd : null;
    sortino = dd > 0 ? (mean - rf) / dd : null;
  }

  const finalEquity = n ? equity[n - 1] : initialCapital + closed.reduce((a, t) => a + t.pnl, 0);
  const years = n > 1 ? (bars[n - 1].t + barMs - bars[0].t) / (365.25 * 86_400_000) : 0;
  const cagr = years > 0 && finalEquity > 0 ? Math.pow(finalEquity / initialCapital, 1 / years) - 1 : null;
  const exposure = n ? inPos.reduce((a, b) => a + b, 0) / n : 0;
  const netProfit = closed.reduce((a, t) => a + t.pnl, 0);

  // ---- downsampled curve (keeps extremes of each bucket) ----
  const curve: [number, number, number, number][] = [];
  if (n) {
    const step = Math.max(1, Math.ceil(n / maxPoints));
    for (let i = 0; i < n; i += step) {
      let pick = i;
      const end = Math.min(n, i + step);
      for (let j = i; j < end; j++) if (ddPct[j] < ddPct[pick]) pick = j;
      curve.push([bars[pick].t, round(equity[pick]), round(ddPct[pick], 3), round(bh[pick])]);
    }
    const last = n - 1;
    if (curve[curve.length - 1][0] !== bars[last].t) curve.push([bars[last].t, round(equity[last]), round(ddPct[last], 3), round(bh[last])]);
  }

  return {
    initialCapital,
    finalEquity,
    openPnl: open.reduce((a, t) => a + t.pnl, 0),
    all: sideStats(closed, initialCapital, barMs),
    long: sideStats(closed.filter((t) => t.side === 'long'), initialCapital, barMs),
    short: sideStats(closed.filter((t) => t.side === 'short'), initialCapital, barMs),
    maxDrawdown: maxDd,
    maxDrawdownPct: maxDdPct * 100,
    maxRunup: maxRu,
    maxRunupPct: maxRuPct * 100,
    buyHoldReturn: initialCapital * bhPct,
    buyHoldReturnPct: bhPct * 100,
    sharpe,
    sortino,
    cagr: cagr == null ? null : cagr * 100,
    calmar: cagr != null && maxDdPct > 0 ? cagr / maxDdPct : null,
    recoveryFactor: maxDd > 0 ? netProfit / maxDd : null,
    exposurePct: exposure * 100,
    bars: n,
    from: n ? bars[0].t : null,
    to: n ? bars[n - 1].t : null,
    curve,
    monthly,
    yearly,
    daily,
  };
}

function sideStats(ts: Trade[], initialCapital: number, barMs: number): SideStats {
  let gp = 0, gl = 0, w = 0, l = 0, e = 0, comm = 0, bestW = -Infinity, worstL = Infinity;
  let cw = 0, cl = 0, mcw = 0, mcl = 0, barsSum = 0, pctSum = 0;
  for (const t of ts) {
    comm += t.commission;
    if (t.pnl > 0) { gp += t.pnl; w++; cw++; cl = 0; if (t.pnl > bestW) bestW = t.pnl; }
    else if (t.pnl < 0) { gl += -t.pnl; l++; cl++; cw = 0; if (t.pnl < worstL) worstL = t.pnl; }
    else { e++; cw = 0; cl = 0; }
    mcw = Math.max(mcw, cw); mcl = Math.max(mcl, cl);
    barsSum += Math.max(0, Math.round(((t.exitTime ?? t.entryTime) - t.entryTime) / barMs));
    const notional = t.qty * t.entryPrice;
    pctSum += notional > 0 ? t.pnl / notional : 0;
  }
  const total = ts.length;
  const net = gp - gl;
  const avgWin = w ? gp / w : null;
  const avgLoss = l ? gl / l : null;
  return {
    netProfit: net,
    netProfitPct: (net / initialCapital) * 100,
    grossProfit: gp,
    grossLoss: gl,
    profitFactor: gl > 0 ? gp / gl : gp > 0 ? null : null,
    totalTrades: total,
    winning: w,
    losing: l,
    even: e,
    winRate: total ? (w / total) * 100 : null,
    avgTrade: total ? net / total : null,
    avgTradePct: total ? (pctSum / total) * 100 : null,
    avgWin,
    avgLoss,
    ratioAvgWinLoss: avgWin != null && avgLoss ? avgWin / avgLoss : null,
    largestWin: w ? bestW : null,
    largestLoss: l ? worstL : null,
    maxConsecWins: mcw,
    maxConsecLosses: mcl,
    avgBarsInTrade: total ? barsSum / total : null,
    commission: comm,
    expectancy: total ? ((w / total) * (avgWin ?? 0)) - ((l / total) * (avgLoss ?? 0)) : null,
  };
}

function medianStep(bars: Bar[]): number {
  const k = Math.min(bars.length - 1, 50);
  const d: number[] = [];
  for (let i = 1; i <= k; i++) d.push(bars[i].t - bars[i - 1].t);
  d.sort((a, b) => a - b);
  return d[Math.floor(d.length / 2)] || 86_400_000;
}

function lowerBound(bars: Bar[], t: number): number {
  let lo = 0, hi = bars.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (bars[mid].t < t) lo = mid + 1; else hi = mid; }
  return Math.min(lo, bars.length - 1);
}

function monthKey(t: number): number {
  const d = new Date(t);
  return d.getUTCFullYear() * 12 + d.getUTCMonth();
}

function round(x: number, d = 2): number {
  const f = 10 ** d;
  return Math.round(x * f) / f;
}

/** Compact summary for agents (no curves). */
export function summarize(r: Report) {
  const a = r.all;
  return {
    period: { from: r.from ? new Date(r.from).toISOString() : null, to: r.to ? new Date(r.to).toISOString() : null, bars: r.bars },
    initialCapital: r.initialCapital,
    finalEquity: round(r.finalEquity),
    netProfit: round(a.netProfit),
    netProfitPct: round(a.netProfitPct),
    openPnl: round(r.openPnl),
    totalTrades: a.totalTrades,
    winRatePct: a.winRate == null ? null : round(a.winRate),
    profitFactor: a.profitFactor == null ? null : round(a.profitFactor, 3),
    maxDrawdown: round(r.maxDrawdown),
    maxDrawdownPct: round(r.maxDrawdownPct),
    sharpe: r.sharpe == null ? null : round(r.sharpe, 3),
    sortino: r.sortino == null ? null : round(r.sortino, 3),
    cagrPct: r.cagr == null ? null : round(r.cagr),
    buyHoldReturnPct: round(r.buyHoldReturnPct),
    exposurePct: round(r.exposurePct),
    avgTrade: a.avgTrade == null ? null : round(a.avgTrade),
    largestWin: a.largestWin == null ? null : round(a.largestWin),
    largestLoss: a.largestLoss == null ? null : round(a.largestLoss),
    commission: round(a.commission),
    long: { trades: r.long.totalTrades, netProfit: round(r.long.netProfit), winRatePct: r.long.winRate == null ? null : round(r.long.winRate) },
    short: { trades: r.short.totalTrades, netProfit: round(r.short.netProfit), winRatePct: r.short.winRate == null ? null : round(r.short.winRate) },
  };
}
