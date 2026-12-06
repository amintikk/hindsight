// Vela DataProvider backed by the Hindsight API. One instance per exchange so that
// "BINANCE:BTCUSDT", "COINBASE:BTC-USD" or "BITSTAMP:BTCUSD" route naturally, including
// symbols referenced from Pine's request.security().

import type { Bar } from '../../../../shared/types.ts';
import { parseTf, tfKey } from '../../../../shared/timeframes.ts';
import { api } from '../api.ts';

export interface VelaBar { time: number; open: number; high: number; low: number; close: number; volume?: number }

/** Every bar served, per series, so the strategy report can be rebuilt client-side. */
export class BarStore {
  private series = new Map<string, Map<number, Bar>>();
  /** Sorted view per series, rebuilt lazily: live ticks only touch its tail, history pages drop it. */
  private sorted = new Map<string, Bar[]>();
  private listeners = new Set<(key: string, last: Bar) => void>();
  key(symbol: string, tf: string) { return `${symbol.toUpperCase()}|${safeKey(tf)}`; }
  add(key: string, bars: Bar[]) {
    let m = this.series.get(key);
    if (!m) { m = new Map(); this.series.set(key, m); }
    const view = this.sorted.get(key);
    for (const b of bars) {
      m.set(b.t, b);
      const tail = view?.[view.length - 1];
      if (view && tail && b.t === tail.t) view[view.length - 1] = b;
      else if (view && (!tail || b.t > tail.t)) view.push(b);
      else this.sorted.delete(key);
    }
    const last = bars[bars.length - 1];
    if (last) for (const l of this.listeners) l(key, last);
  }
  get(key: string): Bar[] {
    let view = this.sorted.get(key);
    if (!view) {
      const m = this.series.get(key);
      if (!m) return [];
      view = [...m.values()].sort((a, b) => a.t - b.t);
      this.sorted.set(key, view);
    }
    return view;
  }
  last(key: string): Bar | undefined {
    const view = this.get(key);
    return view[view.length - 1];
  }
  onBar(fn: (key: string, last: Bar) => void) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
}

export const store = new BarStore();

function safeKey(tf: string) { try { return tfKey(tf); } catch { return tf; } }

const BINANCE_WS: Record<string, string> = {
  '1': '1m', '3': '3m', '5': '5m', '15': '15m', '30': '30m', '60': '1h', '120': '2h', '240': '4h',
  '360': '6h', '480': '8h', '720': '12h', '1D': '1d', '3D': '3d', '1W': '1w', '1M': '1M',
};

/** Bars per request when walking back through history (the server allows up to 50k). */
const BLOCK_BARS = 50_000;

const toBar = (b: number[]): Bar => ({ t: b[0], o: b[1], h: b[2], l: b[3], c: b[4], v: b[5] });

/**
 * Vela backfills deep history in sequential 10k-bar pages; each one is a round trip, so a
 * 100k-bar load paid ten latencies back to back. This fetches history in 50k blocks, answers
 * Vela's pages from memory, and starts the next older block while the current one is consumed.
 */
class HistoryBlocks {
  /**
   * One backward walk per series. `bars`: fetched but not yet handed to Vela (ascending).
   * `oldest`: the oldest bar handed out so far, the `to` of Vela's next page (its backfill
   * overlaps by one bar). `next`: the `to` of the next block to fetch. `complete`: the venue's
   * first bar is in.
   */
  private walks = new Map<string, Walk>();

  async page(symbol: string, tf: string, to: number, limit: number): Promise<Bar[]> {
    const key = `${symbol}|${tf}`;
    let w = this.walks.get(key);
    // a continuation asks for `oldest` (overlap-by-one) or just below it
    const cont = !!w && (to === w.oldest || to === w.oldest - 1);
    if (!w || !cont) {
      // first page, or Vela restarted from elsewhere (new load, market switch): walk from here
      w = { bars: [], oldest: Infinity, next: to, complete: false, inflight: null };
      this.walks.set(key, w);
    }
    const want = cont && to === w.oldest ? limit - 1 : limit;
    while (w.bars.length < want && !w.complete) await this.fetchOlder(symbol, tf, w);
    const out = w.bars.splice(Math.max(0, w.bars.length - want));
    if (out.length) w.oldest = out[0].t;
    // fetch the next block while Vela consumes this one
    if (!w.complete && w.bars.length < limit * 2) this.fetchOlder(symbol, tf, w).catch(() => {});
    return out;
  }

  private fetchOlder(symbol: string, tf: string, w: Walk): Promise<void> {
    if (w.inflight) return w.inflight;
    const to = w.next;
    w.inflight = api.candles({ symbol, tf, to, limit: BLOCK_BARS }).then((r) => {
      const block = r.bars.map(toBar).filter((b) => b.t <= to);
      w.bars = block.concat(w.bars);
      if (block.length) w.next = block[0].t - 1;
      w.complete = block.length < BLOCK_BARS - 1;
    }).finally(() => { w.inflight = null; });
    return w.inflight;
  }
}

interface Walk { bars: Bar[]; oldest: number; next: number; complete: boolean; inflight: Promise<void> | null }

export function createProvider(exchange: string, meta: { mintick?: (ticker: string) => number | undefined } = {}) {
  const idOf = (ticker: string) => `${exchange}:${ticker}`;
  const history = new HistoryBlocks();
  return {
    info() {
      return { name: exchange, displayName: exchange, supportedTimeframes: ['1', '3', '5', '15', '30', '45', '60', '120', '240', '360', '480', '720', '1D', '3D', '1W', '1M'] };
    },
    async getBars(ticker: string, timeframe: string, range: { from?: number; to?: number; limit?: number } = {}): Promise<VelaBar[]> {
      const symbol = idOf(ticker);
      const tf = safeKey(timeframe);
      const out: Bar[] = [];
      let from = range.from;
      const to = range.to;
      if (from == null && to != null) {
        // a page of older history (Vela's backfill): served from 50k blocks
        out.push(...await history.page(symbol, tf, to, Math.min(range.limit ?? 1000, BLOCK_BARS)));
      } else if (from == null) {
        // the newest bars: always fresh, the last one may still be forming
        const r = await api.candles({ symbol, tf, limit: Math.min(range.limit ?? 1000, BLOCK_BARS) });
        for (const b of r.bars) out.push(toBar(b));
      } else {
        for (let guard = 0; guard < 40; guard++) {
          const r = await api.candles({ symbol, tf, from, to });
          for (const b of r.bars) out.push(toBar(b));
          if (r.next == null || (range.limit && out.length >= range.limit)) break;
          from = r.next;
        }
      }
      store.add(store.key(symbol, tf), out);
      return out.map((b) => ({ time: b.t, open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v }));
    },
    async getSymbolInfo(ticker: string) {
      const s = await api.symbol(idOf(ticker)).catch(() => null);
      const mintick = s?.mintick ?? meta.mintick?.(ticker) ?? 0.01;
      return {
        ticker, tickerid: idOf(ticker), prefix: exchange.replace('_FUTURES', ''), root: s?.base ?? ticker,
        description: s?.name ? `${s.name} / ${s.quote}` : ticker, type: 'crypto',
        basecurrency: s?.base, currency: s?.quote, timezone: 'Etc/UTC', session: '24x7',
        mintick, pricescale: Math.round(1 / mintick), minmove: 1, pointvalue: 1, volumetype: 'base',
        timeframes: { finest: '1', default: '1D' },
      };
    },
    subscribe(ticker: string, timeframe: string, onBar: (b: VelaBar) => void) {
      if (exchange !== 'BINANCE') return undefined as any; // others poll getBars
      const tf = safeKey(timeframe);
      const iv = BINANCE_WS[tf];
      if (!iv) return undefined as any;
      const fut = ticker.endsWith('.P');
      const sym = (fut ? ticker.slice(0, -2) : ticker).toLowerCase();
      const url = fut ? `wss://fstream.binance.com/ws/${sym}@kline_${iv}` : `wss://data-stream.binance.vision/ws/${sym}@kline_${iv}`;
      let ws: WebSocket | null = null;
      let closed = false;
      let retry = 0;
      const key = store.key(idOf(ticker), tf);
      const open = () => {
        ws = new WebSocket(url);
        ws.onmessage = (e) => {
          try {
            const k = JSON.parse(e.data).k;
            if (!k) return;
            const bar: Bar = { t: k.t, o: +k.o, h: +k.h, l: +k.l, c: +k.c, v: +k.v };
            store.add(key, [bar]);
            onBar({ time: bar.t, open: bar.o, high: bar.h, low: bar.l, close: bar.c, volume: bar.v });
            retry = 0;
          } catch {}
        };
        ws.onclose = () => { if (!closed) setTimeout(open, Math.min(30_000, 1000 * 2 ** retry++)); };
      };
      open();
      return () => { closed = true; ws?.close(); };
    },
  };
}

export const EXCHANGES = ['BINANCE', 'BITSTAMP', 'COINBASE'] as const;

/** Vela symbol string for a Hindsight id. Futures live under BINANCE with the ".P" suffix. */
export function velaSymbol(id: string) { return id; }

export function tfOk(tf: string) { try { parseTf(tf); return true; } catch { return false; } }
