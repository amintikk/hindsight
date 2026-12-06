import { unzipSync, strFromU8 } from 'fflate';
import type { Bar, SymbolInfo } from '../../shared/types.ts';
import { tfMs } from '../../shared/timeframes.ts';
import { fetchBuffer, fetchJson, Limiter } from '../util.ts';
import type { Source } from './types.ts';

const INTERVAL: Record<string, string> = {
  '1': '1m', '3': '3m', '5': '5m', '15': '15m', '30': '30m', '60': '1h', '120': '2h', '240': '4h',
  '360': '6h', '480': '8h', '720': '12h', '1D': '1d', '3D': '3d', '1W': '1w', '1M': '1M',
};

const restLimiter = new Limiter(4, 60);
const zipLimiter = new Limiter(3);

function parseKlines(rows: any[]): Bar[] {
  return rows.map((k) => ({ t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4], v: +k[5] }));
}

function monthStart(t: number) { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1); }
function nextMonth(t: number) { const d = new Date(t); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1); }

class BinanceBase implements Source {
  natives = Object.keys(INTERVAL);
  exchange: string;
  pageSize: number;
  private hosts: string[];
  private path: string;
  private zipPrefix: string;
  private suffix: string;
  private zipKind: string;
  constructor(exchange: string, hosts: string[], path: string, pageSize: number, zipPrefix: string, suffix: string, zipKind = 'klines') {
    this.exchange = exchange; this.hosts = hosts; this.path = path; this.pageSize = pageSize; this.zipPrefix = zipPrefix; this.suffix = suffix; this.zipKind = zipKind;
  }

  private sym(ticker: string) { return ticker.endsWith(this.suffix) && this.suffix ? ticker.slice(0, -this.suffix.length) : ticker; }

  private async klines(ticker: string, tf: string, params: string): Promise<Bar[]> {
    let err: unknown;
    for (const host of this.hosts) {
      try {
        const rows = await fetchJson<any[]>(`${host}${this.path}?symbol=${this.sym(ticker)}&interval=${INTERVAL[tf]}&${params}`, { limiter: restLimiter, retries: 3 });
        return parseKlines(rows);
      } catch (e) { err = e; }
    }
    throw err;
  }

  async genesis(ticker: string, tf: string) {
    const r = await this.klines(ticker, tf, 'startTime=0&limit=1');
    return r.length ? r[0].t : null;
  }

  async *pages(ticker: string, tf: string, from: number, to: number) {
    let start = from;
    while (start <= to) {
      const page = await this.klines(ticker, tf, `startTime=${start}&endTime=${to}&limit=${this.pageSize}`);
      if (!page.length) return;
      yield page;
      start = page[page.length - 1].t + 1;
      if (page.length < this.pageSize) return;
    }
  }

  /** Monthly archives from data.binance.vision for every full month in [from, to]; the caller fills the rest via REST. */
  async *bulk(ticker: string, tf: string, from: number, to: number) {
    if (tfMs(tf) > 3_600_000) return; // only worth it for fine timeframes
    const months: number[] = [];
    const lastFull = monthStart(Date.now()); // current month is never archived
    for (let m = monthStart(from); m < lastFull && m <= to; m = nextMonth(m)) months.push(m);
    const sym = this.sym(ticker);
    const iv = INTERVAL[tf];
    // download with bounded concurrency but yield in order
    const tasks = months.map((m) => {
      const d = new Date(m);
      const ym = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      return () => fetchBuffer(`https://data.binance.vision/data/${this.zipPrefix}/monthly/${this.zipKind}/${sym}/${iv}/${sym}-${iv}-${ym}.zip`, { limiter: zipLimiter });
    });
    const window = 3;
    const inflight: Promise<Uint8Array | null>[] = [];
    let next = 0;
    while (next < tasks.length && inflight.length < window) inflight.push(tasks[next++]());
    while (inflight.length) {
      const buf = await inflight.shift()!;
      if (next < tasks.length) inflight.push(tasks[next++]());
      if (!buf) continue;
      const files = unzipSync(buf);
      for (const name of Object.keys(files)) {
        const text = strFromU8(files[name]);
        const bars: Bar[] = [];
        for (const line of text.split('\n')) {
          if (!line || line.charCodeAt(0) < 48 || line.charCodeAt(0) > 57) continue; // header / blank
          const p = line.split(',');
          let t = Number(p[0]);
          if (t > 1e14) t = Math.floor(t / 1000); // microseconds since 2025
          if (t < from || t > to) continue;
          bars.push({ t, o: +p[1], h: +p[2], l: +p[3], c: +p[4], v: +p[5] });
        }
        if (bars.length) yield bars;
      }
    }
  }

  async listSymbols(): Promise<SymbolInfo[]> {
    throw new Error('override');
  }
}

export class BinanceSpot extends BinanceBase {
  constructor() {
    // api.binance.com first: from this host it answers in ~0.25 s, while data-api.binance.vision
    // costs ~1.1 s per fresh connection, paid on every chart load (the forming-bar refresh).
    // The market-data mirror stays as a fallback for regions where api.binance.com is blocked.
    super('BINANCE', ['https://api.binance.com', 'https://api1.binance.com', 'https://data-api.binance.vision'], '/api/v3/klines', 1000, 'spot', '');
  }
  async listSymbols(): Promise<SymbolInfo[]> {
    const info = await fetchJson<any>('https://data-api.binance.vision/api/v3/exchangeInfo?permissions=SPOT', { timeoutMs: 60_000 });
    return info.symbols
      .filter((s: any) => s.status === 'TRADING')
      .map((s: any) => {
        const pf = s.filters?.find((f: any) => f.filterType === 'PRICE_FILTER');
        const tick = pf ? Number(pf.tickSize) : 0.01;
        return {
          id: `BINANCE:${s.symbol}`, exchange: 'BINANCE', ticker: s.symbol, base: s.baseAsset, quote: s.quoteAsset,
          type: 'spot', mintick: tick, pricescale: Math.round(1 / tick),
        } satisfies SymbolInfo;
      });
  }
}

export class BinanceFutures extends BinanceBase {
  constructor() {
    super('BINANCE_FUTURES', ['https://fapi.binance.com'], '/fapi/v1/klines', 1500, 'futures/um', '.P');
  }
  async listSymbols(): Promise<SymbolInfo[]> {
    const info = await fetchJson<any>('https://fapi.binance.com/fapi/v1/exchangeInfo', { timeoutMs: 60_000 });
    return info.symbols
      .filter((s: any) => s.status === 'TRADING' && s.contractType === 'PERPETUAL')
      .map((s: any) => {
        const pf = s.filters?.find((f: any) => f.filterType === 'PRICE_FILTER');
        const tick = pf ? Number(pf.tickSize) : 0.01;
        return {
          id: `BINANCE:${s.symbol}.P`, exchange: 'BINANCE_FUTURES', ticker: `${s.symbol}.P`, base: s.baseAsset, quote: s.quoteAsset,
          type: 'perpetual', mintick: tick, pricescale: Math.round(1 / tick),
        } satisfies SymbolInfo;
      });
  }
}

/**
 * Premium index of a USDⓈ-M perpetual as OHLC bars ("BINANCE:BTCUSDT.P_PREMIUM"): (perp - index) / index,
 * the basis that drives funding. Values are fractions (0.0005 = 0.05 %). Symbols are derived on demand.
 */
export class BinancePremium extends BinanceBase {
  constructor() {
    super('BINANCE_PREMIUM', ['https://fapi.binance.com'], '/fapi/v1/premiumIndexKlines', 1500, 'futures/um', '.P_PREMIUM', 'premiumIndexKlines');
  }
  async listSymbols(): Promise<SymbolInfo[]> { return []; }
}

const HOUR = 3_600_000;

/**
 * Funding history of a USDⓈ-M perpetual as hourly bars ("BINANCE:BTCUSDT.P_FUNDING"): one bar per funding
 * event, o=h=l=c=rate in percent (0.01 = 0.01 % per event) and volume = the same rate, so any higher
 * timeframe shows the last rate in close and the summed funding of the bar in volume. Hours without an
 * event have no bar.
 */
export class BinanceFunding implements Source {
  exchange = 'BINANCE_FUNDING';
  natives = ['60'];
  pageSize = 1000;
  private sym(ticker: string) { return ticker.replace(/\.P_FUNDING$/, ''); }
  private async rows(ticker: string, params: string) {
    const rows = await fetchJson<any[]>(`https://fapi.binance.com/fapi/v1/fundingRate?symbol=${this.sym(ticker)}&${params}`, { limiter: restLimiter, retries: 3 });
    return rows.map((r) => ({ t: Math.floor(Number(r.fundingTime) / HOUR) * HOUR, rate: Number(r.fundingRate) * 100 }));
  }
  async genesis(ticker: string) {
    const r = await this.rows(ticker, 'startTime=1500000000000&limit=1'); // startTime=0 is treated as absent (latest event)
    return r.length ? r[0].t : null;
  }
  async *pages(ticker: string, _tf: string, from: number, to: number) {
    let start = from;
    while (start <= to) {
      const rows = await this.rows(ticker, `startTime=${start}&endTime=${to + HOUR - 1}&limit=${this.pageSize}`);
      if (!rows.length) return;
      const bars = new Map<number, Bar>();
      for (const r of rows) bars.set(r.t, { t: r.t, o: r.rate, h: r.rate, l: r.rate, c: r.rate, v: r.rate });
      yield [...bars.values()];
      start = rows[rows.length - 1].t + HOUR;
      if (rows.length < this.pageSize) return;
    }
  }
  async listSymbols(): Promise<SymbolInfo[]> { return []; }
}

/** Binance USDⓈ-M perpetuals that were delisted (status SETTLING): their klines and funding stay downloadable. */
export async function listDelistedPerps(): Promise<SymbolInfo[]> {
  const info = await fetchJson<any>('https://fapi.binance.com/fapi/v1/exchangeInfo', { timeoutMs: 60_000 });
  return info.symbols
    .filter((s: any) => s.contractType === 'PERPETUAL' && s.status === 'SETTLING')
    .map((s: any) => {
      const pf = s.filters?.find((f: any) => f.filterType === 'PRICE_FILTER');
      const tick = pf ? Number(pf.tickSize) : 0.01;
      return {
        id: `BINANCE:${s.symbol}.P`, exchange: 'BINANCE_FUTURES', ticker: `${s.symbol}.P`, base: s.baseAsset, quote: s.quoteAsset,
        type: 'perpetual', mintick: tick, pricescale: Math.round(1 / tick),
        listedAt: Number(s.onboardDate) || undefined, delistedAt: Number(s.deliveryDate) || undefined,
      } satisfies SymbolInfo;
    });
}
