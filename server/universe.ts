import type { SymbolInfo } from '../shared/types.ts';
import { db, getMeta, setMeta, tx } from './db.ts';
import { SOURCES } from './sources/index.ts';
import { listDelistedPerps } from './sources/binance.ts';
import { fetchJson, log } from './util.ts';

let symbols: SymbolInfo[] = [];
const byId = new Map<string, SymbolInfo>();

const QUOTE_PREF: Record<string, number> = { USDT: 7, USD: 6, USDC: 5, FDUSD: 3, EUR: 3, BTC: 2, ETH: 1 };
const EXCH_PREF: Record<string, number> = { BINANCE: 4, BINANCE_FUTURES: 2.5, COINBASE: 2, BITSTAMP: 1.5 };

export function loadFromDb() {
  const rows = db.prepare('SELECT * FROM symbols').all() as any[];
  setSymbols(rows.map((r) => ({
    id: r.id, exchange: r.exchange, ticker: r.ticker, base: r.base, quote: r.quote, type: r.type,
    name: r.name ?? undefined, logo: r.logo ?? undefined, rank: r.rank ?? undefined,
    mintick: r.mintick ?? undefined, pricescale: r.pricescale ?? undefined,
  })));
}

function setSymbols(list: SymbolInfo[]) {
  symbols = list;
  byId.clear();
  for (const s of list) byId.set(s.id.toUpperCase(), s);
}

export function getSymbol(id: string): SymbolInfo | undefined {
  return byId.get(id.toUpperCase()) ?? delistedById.get(id.toUpperCase());
}

// Delisted Binance perpetuals: kept apart from the searchable universe (opt-in), refreshed with it.
const delistedById = new Map<string, SymbolInfo>();
export async function refreshDelisted() {
  const list = await listDelistedPerps();
  delistedById.clear();
  for (const s of list) if (!byId.has(s.id.toUpperCase())) delistedById.set(s.id.toUpperCase(), s);
  log('delisted perpetuals', delistedById.size);
}

export function symbolCount() { return symbols.length; }

interface Coin { name: string; image: string; rank: number }

async function coingecko(): Promise<Map<string, Coin>> {
  const map = new Map<string, Coin>();
  for (let page = 1; page <= 4; page++) {
    try {
      const rows = await fetchJson<any[]>(`https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=${page}`, { retries: 2 });
      for (const c of rows) {
        const sym = String(c.symbol).toUpperCase();
        const rank = c.market_cap_rank ?? 99999;
        const prev = map.get(sym);
        if (!prev || rank < prev.rank) map.set(sym, { name: c.name, image: c.image, rank });
      }
    } catch (e) {
      log('coingecko page failed', page, String(e));
      break;
    }
    await new Promise((r) => setTimeout(r, 2500));
  }
  return map;
}

export async function refreshUniverse(force = false) {
  const last = Number(getMeta('universe_updated') ?? 0);
  if (!force && Date.now() - last < 24 * 3600_000 && symbols.length) return;
  log('refreshing symbol universe');
  const results = await Promise.allSettled(Object.values(SOURCES).map((s) => s.listSymbols()));
  const list: SymbolInfo[] = [];
  results.forEach((r, i) => {
    if (r.status === 'fulfilled') list.push(...r.value);
    else log('listSymbols failed', Object.keys(SOURCES)[i], String(r.reason));
  });
  if (!list.length) return;
  const coins = await coingecko();
  // keep existing names/logos when CoinGecko is unavailable
  const prevById = new Map(symbols.map((s) => [s.id, s]));
  for (const s of list) {
    const c = coins.get(s.base.toUpperCase());
    const p = prevById.get(s.id);
    s.name = c?.name ?? p?.name;
    s.logo = c?.image ?? p?.logo;
    s.rank = c?.rank ?? p?.rank;
  }
  const now = Date.now();
  const failedExchanges = new Set(results.flatMap((r, i) => (r.status === 'rejected' ? [Object.values(SOURCES)[i].exchange] : [])));
  tx(() => {
    const ins = db.prepare(`INSERT INTO symbols (id, exchange, ticker, base, quote, type, name, logo, rank, mintick, pricescale, updated)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET exchange=excluded.exchange, ticker=excluded.ticker, base=excluded.base, quote=excluded.quote,
      type=excluded.type, name=excluded.name, logo=excluded.logo, rank=excluded.rank, mintick=excluded.mintick,
      pricescale=excluded.pricescale, updated=excluded.updated`);
    for (const s of list) ins.run(s.id, s.exchange, s.ticker, s.base, s.quote, s.type, s.name ?? null, s.logo ?? null, s.rank ?? null, s.mintick ?? null, s.pricescale ?? null, now);
    // delisted symbols disappear from search, but only for exchanges that answered
    for (const ex of Object.values(SOURCES).map((s) => s.exchange)) {
      if (!failedExchanges.has(ex)) db.prepare('DELETE FROM symbols WHERE exchange = ? AND updated < ?').run(ex, now);
    }
  });
  setMeta('universe_updated', String(now));
  loadFromDb();
  await refreshDelisted().catch((e) => log('delisted refresh failed', String(e)));
  log('universe ready', symbols.length, 'symbols');
}

const norm = (s: string) => s.toUpperCase().replace(/[\s/:\-_.]/g, '');

export function searchSymbols(q: string, opts: { limit?: number; exchange?: string; type?: string; delisted?: boolean } = {}): SymbolInfo[] {
  const limit = Math.min(opts.limit ?? 30, 200);
  let raw = q.trim();
  let exch = opts.exchange?.toUpperCase();
  const m = /^([A-Za-z_]+):(.*)$/.exec(raw);
  if (m) { exch = m[1].toUpperCase(); raw = m[2]; }
  const nq = norm(raw);
  const lq = raw.toLowerCase();
  const scored: [number, SymbolInfo][] = [];
  const pool = opts.delisted ? [...delistedById.values()] : symbols;
  for (const s of pool) {
    if (exch && s.exchange !== exch && !(exch === 'BINANCE' && s.exchange === 'BINANCE_FUTURES')) continue;
    if (opts.type && s.type !== opts.type) continue;
    let score = 0;
    if (!nq) score = 1;
    else {
      const nt = norm(s.ticker.replace(/\.P$/, ''));
      const full = norm(s.ticker);
      const base = s.base.toUpperCase();
      const name = (s.name ?? '').toLowerCase();
      if (full === nq && full !== nt) score = 130; // explicit "BTCUSDT.P"
      else if (nt === nq) score = 120;
      else if (full.startsWith(nq)) score = 85;
      else if (base === nq) score = 100;
      else if (name === lq) score = 95;
      else if (nt.startsWith(nq)) score = 80 - Math.min(20, nt.length - nq.length);
      else if (base.startsWith(nq)) score = 70;
      else if (name.startsWith(lq)) score = 60;
      else if (name.includes(lq)) score = 40;
      else if (nt.includes(nq)) score = 30;
      else continue;
    }
    score += s.rank ? Math.max(0, (1000 - s.rank) / 40) : 0;
    score += QUOTE_PREF[s.quote] ?? 0;
    score += EXCH_PREF[s.exchange] ?? 0;
    scored.push([score, s]);
  }
  scored.sort((a, b) => b[0] - a[0] || a[1].ticker.localeCompare(b[1].ticker));
  return scored.slice(0, limit).map((x) => x[1]);
}

/** Resolve user input ("BTCUSDT", "binance:btcusdt", "BTC/USDT", "COINBASE:BTC-USD") to a known symbol. */
const derived = new Map<string, SymbolInfo>();

/** "BINANCE:BTCUSDT.P_FUNDING" / ".P_PREMIUM": data series derived from an existing perpetual. */
function derivedSymbol(raw: string): SymbolInfo | undefined {
  const m = /^(?:BINANCE:)?([A-Z0-9]+)\.P_(FUNDING|PREMIUM)$/i.exec(raw);
  if (!m) return undefined;
  const perp = getSymbol(`BINANCE:${m[1].toUpperCase()}.P`);
  if (!perp) return undefined;
  const kind = m[2].toUpperCase();
  const id = `BINANCE:${perp.ticker}_${kind}`;
  let s = derived.get(id);
  if (!s) {
    s = {
      id, exchange: `BINANCE_${kind}`, ticker: `${perp.ticker}_${kind}`, base: perp.base, quote: kind === 'FUNDING' ? '%' : 'ratio',
      type: 'perpetual', name: `${perp.name ?? perp.base} ${kind === 'FUNDING' ? 'funding rate' : 'premium index'}`,
      mintick: kind === 'FUNDING' ? 1e-6 : 1e-8, pricescale: kind === 'FUNDING' ? 1e6 : 1e8,
    };
    derived.set(id, s);
  }
  return s;
}

export function resolveSymbol(input: string): SymbolInfo | undefined {
  const raw = input.trim();
  const d = derivedSymbol(raw);
  if (d) return d;
  const direct = getSymbol(raw.includes(':') ? raw : `BINANCE:${raw}`);
  if (direct) return direct;
  const [ex, t] = raw.includes(':') ? raw.split(':') : [undefined, raw];
  const nt = norm(t);
  const exU = ex?.toUpperCase();
  const cands = symbols.filter((s) => (!exU || s.exchange.startsWith(exU)) && norm(s.ticker) === nt);
  cands.sort((a, b) => (EXCH_PREF[b.exchange] ?? 0) - (EXCH_PREF[a.exchange] ?? 0));
  return cands[0];
}
