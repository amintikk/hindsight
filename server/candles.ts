// Candle cache: contiguous coverage per (symbol, native timeframe), extended backwards to
// the venue's first bar and forwards to now, with aggregation for non-native timeframes.

import type { Bar, SymbolInfo } from '../shared/types.ts';
import { bucketStart, canAggregate, nextBucket, parseTf, tfKey, tfMinutes, tfMs, type Tf } from '../shared/timeframes.ts';
import { config } from './config.ts';
import { db, dbSizeBytes, tx } from './db.ts';
import { SOURCES, type Source } from './sources/index.ts';
import { KeyedMutex, log } from './util.ts';

const mutex = new KeyedMutex();
const NO_DATA = -1;

export class CandleError extends Error {
  code: string;
  constructor(code: 'unknown_symbol' | 'unsupported_timeframe' | 'no_data' | 'too_many', message: string) { super(message); this.code = code; }
}

export function sourceFor(sym: SymbolInfo): Source {
  const s = SOURCES[sym.exchange];
  if (!s) throw new CandleError('unknown_symbol', `No source for ${sym.exchange}`);
  return s;
}

/** Native timeframe to fetch for a requested timeframe (exact, or the coarsest exact divisor). */
export function pickNative(src: Source, tf: Tf): string | null {
  const key = tfKey(tf);
  if (src.natives.includes(key)) return key;
  const natives = src.natives.map((k) => parseTf(k)).sort((a, b) => tfMinutes(b) - tfMinutes(a));
  for (const n of natives) if (canAggregate(n, tf)) return tfKey(n);
  return null;
}

interface SeriesRow { id: number; symbol: string; tf: string; lo: number | null; hi: number | null; genesis: number | null; last_refresh: number | null }

function seriesRow(symbol: string, tf: string): SeriesRow {
  db.prepare('INSERT OR IGNORE INTO series (symbol, tf) VALUES (?, ?)').run(symbol, tf);
  return db.prepare('SELECT id, symbol, tf, lo, hi, genesis, last_refresh FROM series WHERE symbol = ? AND tf = ?').get(symbol, tf) as unknown as SeriesRow;
}

const insertStmt = () => db.prepare('INSERT OR REPLACE INTO candles (sid, t, o, h, l, c, v) VALUES (?, ?, ?, ?, ?, ?, ?)');

function store(sid: number, bars: Bar[]) {
  if (!bars.length) return;
  const st = insertStmt();
  tx(() => { for (const b of bars) st.run(sid, b.t, b.o, b.h, b.l, b.c, b.v); });
}

function bounds(sid: number): { lo: number | null; hi: number | null } {
  const r = db.prepare('SELECT MIN(t) lo, MAX(t) hi FROM candles WHERE sid = ?').get(sid) as any;
  return { lo: r?.lo ?? null, hi: r?.hi ?? null };
}

async function fill(src: Source, sym: SymbolInfo, s: SeriesRow, from: number, to: number, progress?: (n: number) => void) {
  if (from > to) return;
  let count = 0;
  let restFrom = from;
  const ms = tfMs(s.tf);
  if (src.bulk && (to - from) / ms > 40_000) {
    let last = -Infinity;
    for await (const page of src.bulk(sym.ticker, s.tf, from, to)) {
      store(s.id, page);
      count += page.length;
      last = Math.max(last, page[page.length - 1].t);
      progress?.(count);
    }
    if (last > -Infinity) restFrom = Math.max(from, last + 1);
  }
  for await (const page of src.pages(sym.ticker, s.tf, restFrom, to)) {
    store(s.id, page);
    count += page.length;
    progress?.(count);
  }
  return count;
}

/** Make sure [from, to] of the native series is cached (as far as the venue has data). */
export async function ensureNative(sym: SymbolInfo, native: string, from: number, to: number, progress?: (n: number) => void) {
  const src = sourceFor(sym);
  return mutex.run(`${sym.id}|${native}`, async () => {
    let s = seriesRow(sym.id, native);
    const now = Date.now();
    if (s.genesis == null) {
      const g = await src.genesis(sym.ticker, native);
      db.prepare('UPDATE series SET genesis = ? WHERE id = ?').run(g ?? NO_DATA, s.id);
      s = seriesRow(sym.id, native);
    }
    if (s.genesis === NO_DATA) throw new CandleError('no_data', `${sym.id} has no ${native} data`);
    const ms = tfMs(native);
    const start = Math.max(from, s.genesis!);
    const end = Math.min(to, now);
    if (s.lo == null || s.hi == null) {
      await fill(src, sym, s, start, end, progress);
    } else {
      if (start < s.lo) await fill(src, sym, s, start, s.lo - 1, progress);
      const throttle = Math.max(2_000, Math.min(15_000, ms / 4));
      // The throttle only spares re-fetching the forming bar; a stored series that stops well before
      // the requested end is a historical gap and must always be filled (else the reply is truncated).
      const gap = s.hi < Math.min(end, now - 2 * ms);
      if (end > s.hi && (gap || now - (s.last_refresh ?? 0) > throttle)) {
        // re-fetch from the last stored bar: it may have been the forming candle
        await fill(src, sym, s, s.hi, end, progress);
        db.prepare('UPDATE series SET last_refresh = ? WHERE id = ?').run(now, s.id);
      }
    }
    const b = bounds(s.id);
    db.prepare('UPDATE series SET lo = ?, hi = ?, last_access = ?, last_refresh = COALESCE(last_refresh, ?) WHERE id = ?').run(b.lo, b.hi, now, now, s.id);
    return { sid: s.id, genesis: s.genesis!, lo: b.lo, hi: b.hi };
  });
}

function readNative(sid: number, from: number, to: number): Bar[] {
  const rows = db.prepare('SELECT t, o, h, l, c, v FROM candles WHERE sid = ? AND t >= ? AND t <= ? ORDER BY t').all(sid, from, to) as unknown as Bar[];
  return rows;
}

export function aggregate(bars: Bar[], tf: Tf): Bar[] {
  const out: Bar[] = [];
  let cur: Bar | null = null;
  let curEnd = 0;
  for (const b of bars) {
    if (!cur || b.t >= curEnd) {
      if (cur) out.push(cur);
      const start = bucketStart(b.t, tf);
      cur = { t: start, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v };
      curEnd = nextBucket(start, tf);
    } else {
      if (b.h > cur.h) cur.h = b.h;
      if (b.l < cur.l) cur.l = b.l;
      cur.c = b.c;
      cur.v += b.v;
    }
  }
  if (cur) out.push(cur);
  return out;
}

export interface CandleQuery { from?: number; to?: number; limit?: number }

export interface CandleResult { symbol: SymbolInfo; tf: string; native: string; genesis: number; bars: Bar[]; complete: boolean; next: number | null }

async function genesisOf(sym: SymbolInfo, native: string): Promise<number> {
  const src = sourceFor(sym);
  return mutex.run(`${sym.id}|${native}`, async () => {
    const s = seriesRow(sym.id, native);
    if (s.genesis != null) return s.genesis;
    const g = (await src.genesis(sym.ticker, native)) ?? NO_DATA;
    db.prepare('UPDATE series SET genesis = ? WHERE id = ?').run(g, s.id);
    return g;
  });
}

/**
 * Bars for any timeframe. Semantics (like Vela's getBars):
 *  - to+limit (or only to): the last `limit` bars <= to (default 1000).
 *  - from (+to): bars from `from`; from=0 means "since the first bar the venue has".
 *    When the range holds more than maxBars, the first maxBars are returned and `next`
 *    is the `from` of the following page.
 */
export async function getCandles(sym: SymbolInfo, tfRaw: string, q: CandleQuery, opts: { maxBars?: number; progress?: (n: number) => void } = {}): Promise<CandleResult> {
  const tf = parseTf(tfRaw);
  const src = sourceFor(sym);
  const native = pickNative(src, tf);
  if (!native) throw new CandleError('unsupported_timeframe', `${sym.exchange} cannot serve timeframe ${tfKey(tf)}`);
  const maxBars = opts.maxBars ?? config.maxCandlesPerRequest;
  const now = Date.now();
  const span = tfMs(tf);
  const genesis = await genesisOf(sym, native);
  if (genesis === NO_DATA) throw new CandleError('no_data', `${sym.id} has no ${native} data`);
  let to = Math.min(q.to ?? now, now, sym.delistedAt ?? Infinity);
  let from: number;
  let next: number | null = null;
  let limit = q.limit != null ? Math.max(1, Math.min(q.limit, maxBars)) : undefined;
  if (q.from == null) {
    limit ??= Math.min(1000, maxBars);
    from = to - limit * span * 1.02 - span;
  } else {
    from = q.from;
    const start = Math.max(from, genesis);
    const cap = Math.min(limit ?? maxBars, maxBars);
    if ((to - start) / span > cap) {
      to = Math.min(to, start + cap * span);
      next = to + 1;
    }
  }
  from = bucketStart(Math.max(0, from, bucketStart(genesis, tf)), tf);
  if (to < from) return { symbol: sym, tf: tfKey(tf), native, genesis, bars: [], complete: true, next: null };
  const ens = await ensureNative(sym, native, from, to, opts.progress);
  let rows = readNative(ens.sid, Math.max(from, ens.genesis), to);
  if (native !== tfKey(tf)) rows = aggregate(rows, tf);
  if (q.from == null) rows = rows.slice(-limit!);
  else if (limit != null) rows = rows.slice(0, limit);
  if (rows.length > maxBars) rows = q.from == null ? rows.slice(-maxBars) : rows.slice(0, maxBars);
  if (next != null && next > now) next = null;
  return { symbol: sym, tf: tfKey(tf), native, genesis, bars: rows, complete: rows.length > 0 && rows[0].t <= bucketStart(genesis, tf), next };
}

/** Evict fine-grained series (least recently used first) when the cache exceeds its cap. */
export function evictIfNeeded() {
  let size = dbSizeBytes();
  if (size <= config.cacheCapBytes) return;
  const victims = db.prepare(`SELECT id, symbol, tf FROM series WHERE lo IS NOT NULL ORDER BY
      CASE WHEN tf IN ('1','3','5') THEN 0 WHEN tf IN ('15','30') THEN 1 ELSE 2 END, last_access ASC`).all() as any[];
  for (const v of victims) {
    if (size <= config.cacheCapBytes * 0.8) break;
    db.prepare('DELETE FROM candles WHERE sid = ?').run(v.id);
    db.prepare('UPDATE series SET lo = NULL, hi = NULL WHERE id = ?').run(v.id);
    log('evicted', v.symbol, v.tf);
    size = dbSizeBytes();
  }
}
