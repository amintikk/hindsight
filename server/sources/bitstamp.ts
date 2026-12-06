import type { Bar, SymbolInfo } from '../../shared/types.ts';
import { fetchJson, Limiter } from '../util.ts';
import type { Source } from './types.ts';

const STEP: Record<string, number> = {
  '1': 60, '3': 180, '5': 300, '15': 900, '30': 1800, '60': 3600, '120': 7200, '240': 14400,
  '360': 21600, '720': 43200, '1D': 86400, '3D': 259200,
};
const limiter = new Limiter(2, 120);
const BASE = 'https://www.bitstamp.net/api/v2';

export class Bitstamp implements Source {
  exchange = 'BITSTAMP';
  natives = Object.keys(STEP);
  pageSize = 1000;

  private async ohlc(ticker: string, tf: string, startSec: number, endSec: number, limit: number): Promise<Bar[]> {
    const j = await fetchJson<any>(`${BASE}/ohlc/${ticker.toLowerCase()}/?step=${STEP[tf]}&limit=${limit}&start=${startSec}&end=${endSec}`, { limiter });
    const rows = j?.data?.ohlc ?? [];
    return rows.map((r: any) => ({ t: Number(r.timestamp) * 1000, o: +r.open, h: +r.high, l: +r.low, c: +r.close, v: +r.volume }));
  }

  /** First bar at or after `startSec`, scanning forward in windows of `pageSize` bars. */
  private async firstFrom(ticker: string, tf: string, startSec: number, maxWindows: number): Promise<number | null> {
    const now = Math.floor(Date.now() / 1000);
    const step = STEP[tf];
    let start = startSec;
    for (let i = 0; i < maxWindows && start < now; i++) {
      const end = Math.min(now, start + step * (this.pageSize - 1));
      const r = await this.ohlc(ticker, tf, start, end, this.pageSize);
      if (r.length) return r[0].t;
      start = end + step;
    }
    return null;
  }

  async genesis(ticker: string, tf: string) {
    // Bitstamp returns the LAST `limit` bars of a window, so scan forward window by window:
    // daily first (Bitstamp opened in 2011), then refine at the requested step.
    const day = await this.firstFrom(ticker, '1D', 1_309_478_400 /* 2011-07-01 */, 20);
    if (day == null || tf === '1D' || tf === '3D') return tf === '3D' && day != null ? (await this.firstFrom(ticker, tf, day / 1000 - 3 * 86400, 5)) : day;
    return this.firstFrom(ticker, tf, day / 1000, 400);
  }

  async *pages(ticker: string, tf: string, from: number, to: number) {
    const step = STEP[tf];
    let start = Math.floor(from / 1000);
    const endSec = Math.floor(to / 1000);
    while (start <= endSec) {
      const end = Math.min(endSec, start + step * (this.pageSize - 1));
      const page = (await this.ohlc(ticker, tf, start, end, this.pageSize)).filter((b) => b.t >= from && b.t <= to);
      if (page.length) yield page;
      start = end + step;
    }
  }

  async listSymbols(): Promise<SymbolInfo[]> {
    const pairs = await fetchJson<any[]>(`${BASE}/trading-pairs-info/`);
    return pairs
      .filter((p) => p.trading === 'Enabled' && p.market_type !== 'PERPETUAL')
      .map((p) => {
        const [base, quote] = String(p.name).split('/');
        const dec = Number(p.counter_decimals ?? 2);
        return {
          id: `BITSTAMP:${base}${quote}`, exchange: 'BITSTAMP', ticker: `${base}${quote}`, base, quote, type: 'spot',
          mintick: 10 ** -dec, pricescale: 10 ** dec,
        } satisfies SymbolInfo;
      })
      .filter((s) => !['USD', 'EUR', 'GBP'].includes(s.base)); // skip fiat crosses
  }
}
