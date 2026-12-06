import { summarize } from '../../shared/report.ts';
import { config } from '../config.ts';
import { runScript, type BacktestParams } from './pool.ts';

export type Metric = 'netProfit' | 'profitFactor' | 'sharpe' | 'sortino' | 'winRate' | 'maxDrawdownPct' | 'calmar' | 'cagr';

export interface ParamSpec { min?: number; max?: number; step?: number; values?: (number | string | boolean)[] }

export interface OptimizeParams extends Omit<BacktestParams, 'inputs' | 'includeTrades' | 'includeCurve' | 'plotTail'> {
  parameters: Record<string, ParamSpec>;
  fixedInputs?: Record<string, unknown>;
  metric?: Metric;
  method?: 'grid' | 'random';
  maxRuns?: number;
  minTrades?: number;
  /** Fraction (0.1-0.5) of the range kept out of sample to validate the best combination. */
  validationSplit?: number;
}

function expand(spec: ParamSpec): (number | string | boolean)[] {
  if (spec.values?.length) return spec.values.slice(0, 500);
  const { min, max } = spec;
  if (min == null || max == null) throw new Error('Each parameter needs values[] or min/max');
  const step = spec.step && spec.step > 0 ? spec.step : Math.max((max - min) / 10, 1e-9);
  const out: number[] = [];
  for (let v = min; v <= max + step * 1e-9 && out.length < 500; v += step) out.push(Math.round(v * 1e8) / 1e8);
  return out;
}

function metricValue(s: ReturnType<typeof summarize>, r: any, m: Metric): number | null {
  switch (m) {
    case 'netProfit': return s.netProfit;
    case 'profitFactor': return s.profitFactor;
    case 'sharpe': return s.sharpe;
    case 'sortino': return s.sortino;
    case 'winRate': return s.winRatePct;
    case 'maxDrawdownPct': return s.maxDrawdownPct == null ? null : -s.maxDrawdownPct; // lower is better
    case 'calmar': return r.calmar ?? null;
    case 'cagr': return s.cagrPct;
  }
}

function shuffle<T>(a: T[]): T[] {
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

export async function optimize(p: OptimizeParams) {
  const metric: Metric = p.metric ?? 'netProfit';
  const maxRuns = Math.min(p.maxRuns ?? 100, config.maxOptimizeRuns);
  const names = Object.keys(p.parameters ?? {});
  if (!names.length) throw new Error('parameters is empty: pass at least one input title with min/max/step or values');
  if (names.length > 6) throw new Error('At most 6 parameters can be optimized at once');
  const axes = names.map((n) => expand(p.parameters[n]));
  const total = axes.reduce((a, b) => a * b.length, 1);
  let combos: Record<string, unknown>[] = [];
  const build = (idx: number[]) => Object.fromEntries(names.map((n, i) => [n, axes[i][idx[i]]]));
  if (total <= maxRuns && p.method !== 'random') {
    const idx = names.map(() => 0);
    for (let k = 0; k < total; k++) {
      combos.push(build(idx));
      for (let d = names.length - 1; d >= 0; d--) { if (++idx[d] < axes[d].length) break; idx[d] = 0; }
    }
  } else {
    const seen = new Set<string>();
    for (let tries = 0; combos.length < Math.min(maxRuns, total) && tries < maxRuns * 20; tries++) {
      const idx = axes.map((a) => Math.floor(Math.random() * a.length));
      const k = idx.join(',');
      if (!seen.has(k)) { seen.add(k); combos.push(build(idx)); }
    }
    combos = shuffle(combos);
  }

  // in-sample / out-of-sample split
  let inSample = { from: p.from, to: p.to };
  let outSample: { from: number; to?: number } | null = null;
  if (p.validationSplit && p.validationSplit > 0) {
    const probe = await runScript({ ...p, inputs: { ...p.fixedInputs }, includeTrades: false, includeCurve: false });
    const from = probe.from as number, to = probe.to as number;
    const cut = Math.round(from + (to - from) * (1 - Math.min(0.5, Math.max(0.1, p.validationSplit))));
    inSample = { from, to: cut };
    outSample = { from: cut + 1, to: p.to };
  }

  const t0 = Date.now();
  const results: { inputs: Record<string, unknown>; score: number | null; summary: any; error?: string }[] = [];
  const concurrency = Math.max(1, config.engineWorkers) * 2;
  let next = 0;
  const deadline = t0 + 85_000; // stay under Cloudflare's 100 s proxy timeout
  let timedOut = false;
  async function worker() {
    while (next < combos.length) {
      if (Date.now() > deadline) { timedOut = true; return; }
      const inputs = combos[next++];
      try {
        const r = await runScript({ ...p, ...inSample, inputs: { ...p.fixedInputs, ...inputs }, includeTrades: false, includeCurve: false });
        if (!r.report) throw new Error('The script is not a strategy() script');
        const s = summarize(r.report);
        const ok = s.totalTrades >= (p.minTrades ?? 1);
        results.push({ inputs, score: ok ? metricValue(s, r.report, metric) : null, summary: s });
      } catch (e: any) {
        results.push({ inputs, score: null, summary: null, error: String(e?.message ?? e) });
        if (/not a strategy|Undeclared|transpile|Unexpected/i.test(String(e?.message))) { next = combos.length; }
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  results.sort((a, b) => (b.score ?? -Infinity) - (a.score ?? -Infinity));
  const best = results.find((r) => r.score != null) ?? null;
  let validation = null;
  if (best && outSample) {
    const r = await runScript({ ...p, ...outSample, inputs: { ...p.fixedInputs, ...best.inputs }, includeTrades: false, includeCurve: false });
    validation = { period: outSample, summary: r.report ? summarize(r.report) : null };
  }
  const firstError = results.find((r) => r.error)?.error;
  return {
    metric,
    combinationsTotal: total,
    combinationsRun: results.length,
    method: total <= maxRuns && p.method !== 'random' ? 'grid' : 'random',
    ms: Date.now() - t0,
    best,
    validation,
    top: results.slice(0, 25),
    timedOut: timedOut || undefined,
    errors: results.filter((r) => r.error).length,
    firstError,
    /** Every combination that ran (for the trial counter; stripped before replying). */
    tested: results.filter((r) => !r.error).map((r) => r.inputs),
  };
}
