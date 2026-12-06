// Runs one Pine script per message inside a worker thread. Market data is requested from
// the main thread (which owns the SQLite cache) through a tiny RPC.

import { parentPort } from 'node:worker_threads';
import { PineTS, Indicator } from 'pinets';
import { buildReport } from '../../shared/report.ts';
import type { Bar } from '../../shared/types.ts';
import { parseTf, tfMs } from '../../shared/timeframes.ts';
import { convertTrades, toKlines, unpackBars } from './convert.ts';

let rpcSeq = 0;
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: any) => void }>();

function rpc(method: string, params: any): Promise<any> {
  const id = ++rpcSeq;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    parentPort!.postMessage({ type: 'rpc', id, method, params });
  });
}

export interface RunTask {
  kind: 'run';
  source: string;
  symbol: string;
  tf: string;
  from: number;
  to: number;
  inputs?: Record<string, unknown>;
  props?: Record<string, unknown>;
  /** Plot values to return per series (indicator mode). 0 = none. */
  plotTail?: number;
  includeTrades?: boolean;
  includeCurve?: boolean;
}

function makeProvider(main: { symbol: string; tf: string; bars: Bar[] }) {
  return {
    configure() {},
    async getSymbolInfo(tickerId: string) {
      return rpc('symbolInfo', { symbol: tickerId });
    },
    async getMarketData(tickerId: string, timeframe: string, limit?: number, sDate?: number, eDate?: number) {
      const tf = String(timeframe);
      const isMain = (tickerId === main.symbol || tickerId.endsWith(':' + main.symbol.split(':')[1]) || main.symbol.endsWith(':' + tickerId)) && sameTf(tf, main.tf);
      let bars: Bar[];
      if (isMain && main.bars.length) bars = main.bars;
      else {
        const packed: Float64Array = await rpc('candles', { symbol: tickerId, tf, limit, from: sDate, to: eDate, mainSymbol: main.symbol });
        bars = unpackBars(packed);
      }
      return toKlines(bars, tfMs(parseTf(tf)));
    },
  };
}

function sameTf(a: string, b: string) {
  try {
    const x = parseTf(a), y = parseTf(b);
    return x.n === y.n && x.unit === y.unit;
  } catch { return a === b; }
}

async function run(task: RunTask & { bars: Float64Array }) {
  const bars = unpackBars(task.bars);
  const t0 = performance.now();
  const ind = new Indicator(task.source, task.inputs ?? {});
  const decl = ind.getDeclarationType();
  for (const [k, v] of Object.entries(task.props ?? {})) {
    try { (ind.prop as any)[k] = v; } catch (e: any) { throw new Error(`Invalid strategy property "${k}": ${e?.message ?? e}`); }
  }
  const provider = makeProvider({ symbol: task.symbol, tf: task.tf, bars });
  const pine = new PineTS(provider as any, task.symbol, task.tf, undefined, task.from, task.to);
  const ctx: any = await pine.run(ind);
  const ms = performance.now() - t0;
  const lastClose = bars.length ? bars[bars.length - 1].c : 0;
  const inputsMeta = safe(() => ind.getInputsMeta()) ?? [];
  const warnings = (ctx.warnings ?? []).map((w: any) => (typeof w === 'string' ? w : w?.message ?? JSON.stringify(w))).slice(0, 20);

  const plots: Record<string, { time: number; value: number | null }[]> = {};
  const plotNames: string[] = [];
  for (const [name, p] of Object.entries<any>(ctx.plots ?? {})) {
    if (name.startsWith('__')) continue;
    plotNames.push(name);
    if (task.plotTail) {
      const data = p?.data ?? [];
      plots[name] = data.slice(-task.plotTail).map((d: any) => ({ time: d.time, value: typeof d.value === 'number' && Number.isFinite(d.value) ? d.value : null }));
    }
  }

  let report = null, trades = null;
  if (decl === 'strategy' && ctx.strategy) {
    const st = ctx.strategy;
    const ic = Number(st.initial_capital ?? st.config?.initial_capital ?? 10_000);
    const tr = convertTrades(st, lastClose);
    const full = buildReport(bars, tr, ic);
    report = task.includeCurve ? full : { ...full, curve: [], daily: undefined };
    trades = task.includeTrades ? tr : null;
  }
  return {
    kind: decl ?? 'indicator',
    title: ctx.indicator?.title || (/(?:strategy|indicator)\(\s*(?:title\s*=\s*)?["']([^"']+)/.exec(task.source)?.[1] ?? null),
    ms: Math.round(ms),
    bars: bars.length,
    from: bars[0]?.t ?? null,
    to: bars.at(-1)?.t ?? null,
    inputs: inputsMeta,
    plotNames,
    plots,
    report,
    trades,
    warnings,
  };
}

function safe<T>(fn: () => T): T | undefined { try { return fn(); } catch { return undefined; } }

parentPort!.on('message', async (msg: any) => {
  if (msg.type === 'rpc-result') {
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    if (msg.error) p.reject(new Error(msg.error)); else p.resolve(msg.result);
    return;
  }
  if (msg.type === 'task') {
    try {
      const result = await run(msg.task);
      parentPort!.postMessage({ type: 'done', id: msg.id, result });
    } catch (e: any) {
      parentPort!.postMessage({ type: 'done', id: msg.id, error: String(e?.message ?? e) });
    }
  }
});
