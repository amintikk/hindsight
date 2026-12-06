import type { Bar, SymbolInfo } from '../../shared/types.ts';
import { fetchJson, Limiter } from '../util.ts';
import type { Source } from './types.ts';

const GRAN: Record<string, number> = { '1': 60, '5': 300, '15': 900, '60': 3600, '360': 21600, '1D': 86400 };
const limiter = new Limiter(3, 120); // public limit ~10 req/s
const BASE = 'https://api.exchange.coinbase.com';
const EARLIEST = Date.UTC(2014, 11, 1);

export class Coinbase implements Source {
  exchange = 'COINBASE';
  natives = Object.keys(GRAN);
  pageSize = 300;

  private async candles(ticker: string, tf: string, from: number, to: number): Promise<Bar[]> {
    const g = GRAN[tf];
    const rows = await fetchJson<number[][]>(
      `${BASE}/products/${ticker}/candles?granularity=${g}&start=${new Date(from).toISOString()}&end=${new Date(to).toISOString()}`,
      { limiter },
    );
    // [time, low, high, open, close, volume], newest first
    return rows.map((r) => ({ t: r[0] * 1000, l: r[1], h: r[2], o: r[3], c: r[4], v: r[5] })).sort((a, b) => a.t - b.t);
  }

  async genesis(ticker: string, tf: string) {
    const g = GRAN[tf] * 1000;
    // daily scan first (300 days per call), then refine at the requested granularity
    let t = EARLIEST;
    const now = Date.now();
    let day: number | null = null;
    while (t < now) {
      const end = Math.min(now, t + 299 * 86_400_000);
      const r = await this.candles(ticker, '1D', t, end);
      if (r.length) { day = r[0].t; break; }
      t = end;
    }
    if (day == null || tf === '1D') return day;
    let s = day;
    for (let i = 0; i < 200 && s < now; i++) {
      const end = Math.min(now, s + 299 * g);
      const r = await this.candles(ticker, tf, s, end);
      if (r.length) return r[0].t;
      s = end;
    }
    return null;
  }

  async *pages(ticker: string, tf: string, from: number, to: number) {
    const g = GRAN[tf] * 1000;
    let s = from;
    while (s <= to) {
      const end = Math.min(to, s + 299 * g);
      const page = (await this.candles(ticker, tf, s, end)).filter((b) => b.t >= from && b.t <= to);
      if (page.length) yield page;
      s = end + g;
    }
  }

  async listSymbols(): Promise<SymbolInfo[]> {
    const products = await fetchJson<any[]>(`${BASE}/products`);
    return products
      .filter((p) => p.status === 'online' && !p.trading_disabled && !p.auction_mode)
      .map((p) => {
        const tick = Number(p.quote_increment) || 0.01;
        return {
          id: `COINBASE:${p.id}`, exchange: 'COINBASE', ticker: p.id, base: p.base_currency, quote: p.quote_currency, type: 'spot',
          mintick: tick, pricescale: Math.round(1 / tick),
        } satisfies SymbolInfo;
      });
  }
}
