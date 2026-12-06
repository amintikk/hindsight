// Live last-trade prices and perpetual funding, straight from each venue (1 s cache).

import type { SymbolInfo } from '../../shared/types.ts';
import { fetchJson, Limiter } from '../util.ts';

const lim = new Limiter(6, 30);
const cache = new Map<string, { t: number; p: number }>();

export async function lastPrice(sym: SymbolInfo): Promise<number> {
  const hit = cache.get(sym.id);
  if (hit && Date.now() - hit.t < 1000) return hit.p;
  let p: number;
  switch (sym.exchange) {
    case 'BINANCE': p = Number((await fetchJson<any>(`https://data-api.binance.vision/api/v3/ticker/price?symbol=${sym.ticker}`, { limiter: lim, retries: 2 })).price); break;
    case 'BINANCE_FUTURES': p = Number((await fetchJson<any>(`https://fapi.binance.com/fapi/v1/ticker/price?symbol=${sym.ticker.replace(/\.P$/, '')}`, { limiter: lim, retries: 2 })).price); break;
    case 'BITSTAMP': p = Number((await fetchJson<any>(`https://www.bitstamp.net/api/v2/ticker/${sym.ticker.toLowerCase()}/`, { limiter: lim, retries: 2 })).last); break;
    case 'COINBASE': p = Number((await fetchJson<any>(`https://api.exchange.coinbase.com/products/${sym.ticker}/ticker`, { limiter: lim, retries: 2 })).price); break;
    default: throw new Error(`No live price for ${sym.exchange}`);
  }
  if (!Number.isFinite(p) || p <= 0) throw new Error(`Invalid price for ${sym.id}`);
  cache.set(sym.id, { t: Date.now(), p });
  return p;
}

export interface FundingEvent { time: number; rate: number; mark: number }

/** Real funding events of a Binance perpetual since `from` (ms). */
export async function fundingSince(sym: SymbolInfo, from: number): Promise<FundingEvent[]> {
  if (sym.exchange !== 'BINANCE_FUTURES') return [];
  const rows = await fetchJson<any[]>(`https://fapi.binance.com/fapi/v1/fundingRate?symbol=${sym.ticker.replace(/\.P$/, '')}&startTime=${from}&limit=100`, { limiter: lim, retries: 2 });
  return rows.map((r) => ({ time: Number(r.fundingTime), rate: Number(r.fundingRate), mark: Number(r.markPrice) })).filter((r) => r.time > from);
}

/** Quote currencies the demo ledger (kept in USD) can settle 1:1. */
export const USD_QUOTES = new Set(['USDT', 'USDC', 'USD', 'FDUSD', 'BUSD', 'TUSD', 'DAI']);
