import { Worker } from 'node:worker_threads';
import { createHash } from 'node:crypto';
import { config } from '../config.ts';
import { getCandles, CandleError } from '../candles.ts';
import { resolveSymbol } from '../universe.ts';
import { tfMs, parseTf } from '../../shared/timeframes.ts';
import type { RunTask } from './worker.ts';
import { packBars } from './convert.ts';
import { log } from '../util.ts';

const WORKER_URL = new URL('./worker.ts', import.meta.url);

interface Job { id: number; task: any; transfer: ArrayBuffer[]; resolve: (v: any) => void; reject: (e: any) => void }

class Slot {
  worker!: Worker;
  busy: Job | null = null;
  timer: NodeJS.Timeout | null = null;
  constructor() { this.spawn(); }
  spawn() {
    this.worker = new Worker(WORKER_URL, { execArgv: ['--disable-warning=ExperimentalWarning'], resourceLimits: { maxOldGenerationSizeMb: 1024 } });
    this.worker.on('message', (m) => this.onMessage(m));
    this.worker.on('error', (e) => this.fail(String(e?.message ?? e)));
    this.worker.on('exit', (code) => { if (this.busy) this.fail(`engine worker exited (${code})`); });
  }
  private fail(msg: string) {
    const job = this.busy;
    this.clear();
    if (job) job.reject(new Error(msg));
    try { this.worker.removeAllListeners(); this.worker.terminate(); } catch {}
    this.spawn();
    pump();
  }
  private clear() { if (this.timer) clearTimeout(this.timer); this.timer = null; this.busy = null; }
  async onMessage(m: any) {
    if (m.type === 'rpc') {
      try {
        const result = await handleRpc(m.method, m.params);
        const transfer = result instanceof Float64Array ? [result.buffer as ArrayBuffer] : [];
        this.worker.postMessage({ type: 'rpc-result', id: m.id, result }, transfer);
      } catch (e: any) {
        this.worker.postMessage({ type: 'rpc-result', id: m.id, error: String(e?.message ?? e) });
      }
      return;
    }
    if (m.type === 'done' && this.busy && m.id === this.busy.id) {
      const job = this.busy;
      this.clear();
      if (m.error) job.reject(new Error(m.error)); else job.resolve(m.result);
      pump();
    }
  }
  start(job: Job) {
    this.busy = job;
    this.timer = setTimeout(() => this.fail(`Script exceeded the ${Math.round(config.engineTimeoutMs / 1000)} s time limit`), config.engineTimeoutMs);
    this.worker.postMessage({ type: 'task', id: job.id, task: job.task }, job.transfer);
  }
}

let slots: Slot[] = [];
const queue: Job[] = [];
let seq = 0;
const MAX_QUEUE = 50;

export function startPool() { slots = Array.from({ length: Math.max(1, config.engineWorkers) }, () => new Slot()); }

function pump() {
  for (const s of slots) {
    if (!queue.length) return;
    if (!s.busy) s.start(queue.shift()!);
  }
}

export function queueDepth() { return { running: slots.filter((s) => s.busy).length, queued: queue.length, workers: slots.length }; }

function submit(task: any, transfer: ArrayBuffer[]): Promise<any> {
  if (queue.length >= MAX_QUEUE) return Promise.reject(new Error('Engine busy, try again in a moment'));
  return new Promise((resolve, reject) => { queue.push({ id: ++seq, task, transfer, resolve, reject }); pump(); });
}

async function handleRpc(method: string, p: any) {
  if (method === 'symbolInfo') {
    const s = resolveSymbol(p.symbol);
    if (!s) throw new Error(`Unknown symbol ${p.symbol}`);
    return syminfo(s);
  }
  if (method === 'candles') {
    const s = resolveSymbol(p.symbol);
    if (!s) throw new Error(`Unknown symbol ${p.symbol}`);
    const r = await getCandles(s, p.tf, p.from != null ? { from: p.from, to: p.to } : { limit: p.limit ?? 5000 }, { maxBars: config.maxBacktestBars });
    return packBars(r.bars);
  }
  throw new Error(`Unknown rpc ${method}`);
}

export function syminfo(s: NonNullable<ReturnType<typeof resolveSymbol>>) {
  return {
    ticker: s.ticker, tickerid: s.id, prefix: s.exchange.replace('_FUTURES', ''), root: s.base, description: s.name ? `${s.name} / ${s.quote}` : s.ticker,
    type: 'crypto', basecurrency: s.base, currency: s.quote, timezone: 'Etc/UTC', session: '24x7',
    mintick: s.mintick ?? 0.01, pricescale: s.pricescale ?? 100, minmove: 1, pointvalue: 1, volumetype: 'base',
    main_tickerid: s.id, current_contract: '', isin: '', country: '', employees: 0, industry: '', sector: '',
  };
}

// ---------------------------------------------------------------- public API

export interface BacktestParams {
  source: string;
  symbol: string;
  timeframe: string;
  from?: number;
  to?: number;
  inputs?: Record<string, unknown>;
  properties?: Record<string, unknown>;
  includeTrades?: boolean;
  includeCurve?: boolean;
  plotTail?: number;
}

const cache = new Map<string, any>();
const CACHE_MAX = 64;

export async function runScript(p: BacktestParams) {
  const sym = resolveSymbol(p.symbol);
  if (!sym) throw new CandleError('unknown_symbol', `Unknown symbol "${p.symbol}". Use search_symbols to find the exact id.`);
  if (!p.source || p.source.length > 200_000) throw new Error('Script source is empty or too large');
  const tf = parseTf(p.timeframe);
  // default range: full history for >= 1h, otherwise the latest 100k bars
  let q: { from?: number; to?: number; limit?: number };
  if (p.from != null) q = { from: p.from, to: p.to };
  else if (tfMs(tf) >= 3_600_000) q = { from: 0, to: p.to };
  else q = { to: p.to, limit: 100_000 };
  const candles = await getCandles(sym, p.timeframe, q, { maxBars: config.maxBacktestBars });
  if (!candles.bars.length) throw new CandleError('no_data', 'No bars in the requested range');
  const key = createHash('sha256').update(JSON.stringify([p.source, sym.id, candles.tf, candles.bars[0].t, candles.bars.at(-1)!.t, candles.bars.at(-1)!.c, p.inputs, p.properties, !!p.includeTrades, !!p.includeCurve, p.plotTail ?? 0])).digest('hex');
  const hit = cache.get(key);
  if (hit) return hit;
  const packed = packBars(candles.bars);
  const task: RunTask & { bars: Float64Array } = {
    kind: 'run', source: p.source, symbol: sym.id, tf: candles.tf,
    from: candles.bars[0].t, to: candles.bars.at(-1)!.t + tfMs(tf) - 1,
    inputs: p.inputs, props: p.properties, plotTail: p.plotTail ?? 0,
    includeTrades: p.includeTrades, includeCurve: p.includeCurve, bars: packed,
  };
  const t0 = Date.now();
  const result = await submit(task, [packed.buffer as ArrayBuffer]);
  const out = { symbol: sym.id, timeframe: candles.tf, truncated: candles.next != null, ...result, totalMs: Date.now() - t0 };
  cache.set(key, out);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
  log('run', sym.id, candles.tf, candles.bars.length, 'bars', out.ms, 'ms');
  return out;
}
