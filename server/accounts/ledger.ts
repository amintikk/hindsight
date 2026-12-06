// Paper-trading ledger: one netted position per symbol, USD-settled margin account.
//   equity = cash + unrealized PnL;  margin used = |qty| * mark / leverage.
// Market and triggered stop orders pay the taker fee plus slippage; resting limits pay maker.

import { randomUUID } from 'node:crypto';
import type { SymbolInfo } from '../../shared/types.ts';
import { getCandles } from '../candles.ts';
import { resolveSymbol } from '../universe.ts';
import { log } from '../util.ts';
import { adb, atx } from './db.ts';
import { fundingSince, lastPrice, USD_QUOTES } from './prices.ts';

export interface FeeModel {
  makerPct: number;      // e.g. 0.1  -> 0.1 %
  takerPct: number;
  slippageBps: number;   // adverse slippage on market / stop fills, basis points
  leverage: number;      // max leverage (1 = spot-like)
  allowShort: boolean;
  funding: boolean;      // apply real Binance funding to perpetual positions
}

export const DEFAULT_FEES: FeeModel = { makerPct: 0.1, takerPct: 0.1, slippageBps: 2, leverage: 1, allowShort: true, funding: true };

export function normFees(f: Partial<FeeModel> | undefined): FeeModel {
  const x = { ...DEFAULT_FEES, ...(f ?? {}) };
  const clamp = (v: number, lo: number, hi: number, d: number) => (Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : d);
  return {
    makerPct: clamp(x.makerPct, -0.1, 5, DEFAULT_FEES.makerPct),
    takerPct: clamp(x.takerPct, 0, 5, DEFAULT_FEES.takerPct),
    slippageBps: clamp(x.slippageBps, 0, 500, DEFAULT_FEES.slippageBps),
    leverage: clamp(x.leverage, 1, 125, 1),
    allowShort: !!x.allowShort,
    funding: !!x.funding,
  };
}

export class LedgerError extends Error {
  status = 400;
}

interface Pos { account_id: string; symbol: string; qty: number; avg: number; realized: number; fees: number; funding: number; opened: number; funding_checked: number }
interface Acc { id: string; cash: number; initial: number; fees: string; status: string; kind: string }

const EPS = 1e-12;

export function tradable(id: string): SymbolInfo {
  const s = resolveSymbol(id);
  if (!s) throw new LedgerError(`Unknown symbol ${id}`);
  if (!USD_QUOTES.has(s.quote)) throw new LedgerError(`Demo accounts settle in USD: pick a USD, USDT or USDC pair (got ${s.id})`);
  return s;
}

function account(id: string): Acc {
  const a = adb.prepare('SELECT id, cash, initial, fees, status, kind FROM accounts WHERE id = ?').get(id) as Acc | undefined;
  if (!a) throw new LedgerError('Account not found');
  return a;
}

function positions(accountId: string): Pos[] {
  return adb.prepare('SELECT * FROM positions WHERE account_id = ?').all(accountId) as unknown as Pos[];
}

export async function marks(symbols: string[]): Promise<Map<string, number>> {
  const m = new Map<string, number>();
  await Promise.all([...new Set(symbols)].map(async (id) => {
    const s = resolveSymbol(id);
    if (!s) return;
    try { m.set(id, await lastPrice(s)); } catch (e) { log('price failed', id, String(e)); }
  }));
  return m;
}

export function valuation(acc: Acc, pos: Pos[], mk: Map<string, number>) {
  const fees = normFees(JSON.parse(acc.fees));
  let upnl = 0, used = 0, exposure = 0;
  const rows = pos.map((p) => {
    const mark = mk.get(p.symbol) ?? p.avg;
    const u = p.qty * (mark - p.avg);
    upnl += u;
    used += (Math.abs(p.qty) * mark) / fees.leverage;
    exposure += Math.abs(p.qty) * mark;
    return { ...p, mark, upnl: u, notional: Math.abs(p.qty) * mark, side: p.qty > 0 ? 'long' : 'short', pnlPct: p.avg ? (u / (Math.abs(p.qty) * p.avg)) * 100 : 0 };
  });
  const equity = acc.cash + upnl;
  return { equity, cash: acc.cash, upnl, marginUsed: used, freeMargin: equity - used, exposure, leverageUsed: equity > 0 ? exposure / equity : 0, positions: rows, fees };
}

/** Apply one execution to the account (inside a transaction). */
function applyFill(accId: string, symbol: string, side: 'buy' | 'sell', qty: number, price: number, liquidity: 'maker' | 'taker', orderId: string | null, t: number, fees: FeeModel) {
  const rate = (liquidity === 'maker' ? fees.makerPct : fees.takerPct) / 100;
  const fee = qty * price * rate;
  const signed = side === 'buy' ? qty : -qty;
  const p = adb.prepare('SELECT * FROM positions WHERE account_id = ? AND symbol = ?').get(accId, symbol) as Pos | undefined;
  let realized = 0;
  if (!p) {
    adb.prepare('INSERT INTO positions (account_id, symbol, qty, avg, realized, fees, funding, opened, funding_checked) VALUES (?, ?, ?, ?, 0, ?, 0, ?, ?)').run(accId, symbol, signed, price, fee, t, t);
  } else {
    let qtyNew = p.qty + signed;
    let avg = p.avg;
    if (Math.sign(p.qty) === Math.sign(signed) || Math.abs(p.qty) < EPS) {
      avg = (Math.abs(p.qty) * p.avg + qty * price) / Math.abs(qtyNew);
    } else {
      const closing = Math.min(qty, Math.abs(p.qty));
      realized = closing * (price - p.avg) * Math.sign(p.qty);
      if (Math.abs(qtyNew) > EPS && Math.sign(qtyNew) !== Math.sign(p.qty)) avg = price; // flipped
    }
    if (Math.abs(qtyNew) < 1e-10) {
      adb.prepare('DELETE FROM positions WHERE account_id = ? AND symbol = ?').run(accId, symbol);
    } else {
      const flipped = Math.sign(qtyNew) !== Math.sign(p.qty);
      adb.prepare('UPDATE positions SET qty = ?, avg = ?, realized = realized + ?, fees = fees + ?, opened = ? WHERE account_id = ? AND symbol = ?')
        .run(qtyNew, avg, realized, fee, flipped ? t : p.opened, accId, symbol);
    }
  }
  adb.prepare('UPDATE accounts SET cash = cash + ? WHERE id = ?').run(realized - fee, accId);
  adb.prepare('INSERT INTO fills (account_id, order_id, symbol, side, qty, price, fee, realized, liquidity, t) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(accId, orderId, symbol, side, qty, price, fee, realized, liquidity, t);
  return { fee, realized };
}

export interface OrderInput {
  symbol: string;
  side: 'buy' | 'sell';
  type?: 'market' | 'limit' | 'stop';
  qty?: number;
  notional?: number;      // USD value instead of qty
  equityPct?: number;     // % of equity (times leverage) instead of qty
  price?: number;         // limit price
  stop?: number;          // stop trigger
  tp?: number;            // attached take profit (price)
  sl?: number;            // attached stop loss (price)
  reduceOnly?: boolean;
}

function slip(price: number, side: 'buy' | 'sell', bps: number) { return price * (1 + (side === 'buy' ? 1 : -1) * bps / 10_000); }

function checkRisk(acc: Acc, fees: FeeModel, val: ReturnType<typeof valuation>, symbol: string, side: 'buy' | 'sell', qty: number, price: number, reduceOnly: boolean) {
  const pos = val.positions.find((p) => p.symbol === symbol);
  const cur = pos?.qty ?? 0;
  const signed = side === 'buy' ? qty : -qty;
  const next = cur + signed;
  if (reduceOnly) {
    if (Math.sign(signed) === Math.sign(cur) || Math.abs(cur) < EPS) throw new LedgerError('Reduce-only order would increase the position');
    if (Math.abs(signed) > Math.abs(cur) + EPS) throw new LedgerError('Reduce-only order is larger than the position');
    return;
  }
  if (!fees.allowShort && next < -EPS) throw new LedgerError('Short selling is disabled on this account');
  const increase = Math.max(0, Math.abs(next) - Math.abs(cur));
  if (increase <= EPS) return;
  const need = (increase * price) / fees.leverage + increase * price * fees.takerPct / 100;
  if (need > val.freeMargin + 1e-6) throw new LedgerError(`Insufficient margin: needs ${need.toFixed(2)} USD, free ${Math.max(0, val.freeMargin).toFixed(2)} USD`);
}

export async function placeOrder(accId: string, o: OrderInput) {
  const acc = account(accId);
  if (acc.kind !== 'manual') throw new LedgerError('Strategy accounts are driven by their script; place orders on a manual account');
  if (acc.status !== 'active') throw new LedgerError('Account is not active');
  const sym = tradable(o.symbol);
  const side = o.side === 'sell' ? 'sell' : o.side === 'buy' ? 'buy' : (() => { throw new LedgerError('side must be buy or sell'); })();
  const type = o.type ?? 'market';
  if (!['market', 'limit', 'stop'].includes(type)) throw new LedgerError('type must be market, limit or stop');
  const fees = normFees(JSON.parse(acc.fees));
  const pos = positions(accId);
  const mk = await marks([sym.id, ...pos.map((p) => p.symbol)]);
  const last = mk.get(sym.id);
  if (!last) throw new LedgerError('No live price available, try again');
  const val = valuation(acc, pos, mk);
  const refPrice = type === 'limit' ? Number(o.price) : type === 'stop' ? Number(o.stop) : last;
  if (!(refPrice > 0)) throw new LedgerError(type === 'limit' ? 'Limit orders need price' : 'Stop orders need stop');
  let qty = Number(o.qty);
  if (!(qty > 0) && o.notional) qty = Number(o.notional) / refPrice;
  if (!(qty > 0) && o.equityPct) qty = (val.equity * Number(o.equityPct) / 100 * fees.leverage) / refPrice;
  if (!(qty > 0) || !Number.isFinite(qty)) throw new LedgerError('Give qty, notional or equityPct');
  if (o.reduceOnly) {
    const cur = pos.find((p) => p.symbol === sym.id)?.qty ?? 0;
    qty = Math.min(qty, Math.abs(cur));
    if (qty <= EPS) throw new LedgerError('No position to reduce');
  }
  if (o.tp != null && o.sl != null) {
    const dir = side === 'buy' ? 1 : -1;
    if ((o.tp - refPrice) * dir <= 0) throw new LedgerError('Take profit must be beyond the entry price');
    if ((refPrice - o.sl) * dir <= 0) throw new LedgerError('Stop loss must be on the losing side of the entry price');
  }

  const now = Date.now();
  const id = randomUUID();
  const marketable = type === 'market' || (type === 'limit' && (side === 'buy' ? last <= o.price! : last >= o.price!)) || (type === 'stop' && (side === 'buy' ? last >= o.stop! : last <= o.stop!));
  if (!marketable) {
    checkRisk(acc, fees, val, sym.id, side, qty, refPrice, !!o.reduceOnly);
    adb.prepare(`INSERT INTO orders (id, account_id, symbol, side, type, qty, price, stop, tp, sl, reduce_only, status, created, updated)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`)
      .run(id, accId, sym.id, side, type, qty, o.price ?? null, o.stop ?? null, o.tp ?? null, o.sl ?? null, o.reduceOnly ? 1 : 0, now, now);
    return orderRow(id);
  }
  const slipped = slip(last, side, fees.slippageBps);
  // a marketable limit takes liquidity but never fills worse than its limit
  const fillPrice = type === 'limit' ? (side === 'buy' ? Math.min(o.price!, slipped) : Math.max(o.price!, slipped)) : slipped;
  checkRisk(acc, fees, val, sym.id, side, qty, fillPrice, !!o.reduceOnly);
  atx(() => {
    adb.prepare(`INSERT INTO orders (id, account_id, symbol, side, type, qty, price, stop, tp, sl, reduce_only, status, created, updated)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'filled', ?, ?)`)
      .run(id, accId, sym.id, side, type, qty, o.price ?? null, o.stop ?? null, o.tp ?? null, o.sl ?? null, o.reduceOnly ? 1 : 0, now, now);
    const { fee } = applyFill(accId, sym.id, side, qty, fillPrice, 'taker', id, now, fees);
    adb.prepare('UPDATE orders SET fill_price = ?, fee = ? WHERE id = ?').run(fillPrice, fee, id);
    attachBrackets(accId, id, sym.id, side, qty, o.tp, o.sl, now);
  });
  return orderRow(id);
}

function attachBrackets(accId: string, parentId: string, symbol: string, side: 'buy' | 'sell', qty: number, tp: number | null | undefined, sl: number | null | undefined, now: number) {
  const exit = side === 'buy' ? 'sell' : 'buy';
  const ins = adb.prepare(`INSERT INTO orders (id, account_id, symbol, side, type, qty, price, stop, reduce_only, parent_id, oco_group, status, created, updated)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, 'open', ?, ?)`);
  if (tp != null) ins.run(randomUUID(), accId, symbol, exit, 'limit', qty, tp, null, parentId, parentId, now, now);
  if (sl != null) ins.run(randomUUID(), accId, symbol, exit, 'stop', qty, null, sl, parentId, parentId, now, now);
}

export function orderRow(id: string) { return adb.prepare('SELECT * FROM orders WHERE id = ?').get(id); }

export function cancelOrder(accId: string, orderId: string) {
  const r = adb.prepare("UPDATE orders SET status = 'cancelled', reason = 'user', updated = ? WHERE id = ? AND account_id = ? AND status = 'open'").run(Date.now(), orderId, accId);
  if (!r.changes) throw new LedgerError('Order not found or not open');
  return orderRow(orderId);
}

export async function closePosition(accId: string, symbol: string, pct = 100) {
  const p = adb.prepare('SELECT * FROM positions WHERE account_id = ? AND symbol = ?').get(accId, symbol) as Pos | undefined;
  if (!p) throw new LedgerError('No open position on ' + symbol);
  const qty = Math.abs(p.qty) * Math.min(100, Math.max(1, pct)) / 100;
  const r = await placeOrder(accId, { symbol, side: p.qty > 0 ? 'sell' : 'buy', type: 'market', qty, reduceOnly: true });
  if (pct >= 100) adb.prepare("UPDATE orders SET status = 'cancelled', reason = 'position closed', updated = ? WHERE account_id = ? AND symbol = ? AND status = 'open' AND reduce_only = 1").run(Date.now(), accId, symbol);
  return r;
}

// ---------------------------------------------------------------- background matching

const lastChecked = new Map<string, number>();

export async function matchOnce() {
  const open = adb.prepare("SELECT o.*, a.fees AS acc_fees FROM orders o JOIN accounts a ON a.id = o.account_id WHERE o.status = 'open' AND a.status = 'active' ORDER BY o.created").all() as any[];
  const bySymbol = new Map<string, any[]>();
  for (const o of open) { if (!bySymbol.has(o.symbol)) bySymbol.set(o.symbol, []); bySymbol.get(o.symbol)!.push(o); }
  for (const [symbol, orders] of bySymbol) {
    const sym = resolveSymbol(symbol);
    if (!sym) continue;
    const since = Math.min(...orders.map((o) => o.created), lastChecked.get(symbol) ?? Infinity);
    let bars: { t: number; o: number; h: number; l: number; c: number }[] = [];
    try {
      bars = (await getCandles(sym, '1', { from: Math.floor(since / 60_000) * 60_000 }, { maxBars: 5000 })).bars;
      const live = await lastPrice(sym);
      bars.push({ t: Date.now(), o: live, h: live, l: live, c: live });
    } catch (e) { log('match data failed', symbol, String(e)); continue; }
    lastChecked.set(symbol, Date.now() - 120_000);
    for (const o of orders) {
      const still = adb.prepare("SELECT status FROM orders WHERE id = ?").get(o.id) as any;
      if (still?.status !== 'open') continue;
      for (const b of bars) {
        if (b.t + 60_000 <= o.created) continue; // bar entirely before the order
        const fees = normFees(JSON.parse(o.acc_fees));
        let fill: number | null = null, liq: 'maker' | 'taker' = 'maker';
        if (o.type === 'limit') {
          const after = b.t > o.created; // bar opened after the order: a gap fills at the open
          if (o.side === 'buy' && b.l <= o.price) fill = after ? Math.min(o.price, b.o) : o.price;
          if (o.side === 'sell' && b.h >= o.price) fill = after ? Math.max(o.price, b.o) : o.price;
        } else if (o.type === 'stop') {
          if (o.side === 'buy' && b.h >= o.stop) { fill = slip(Math.max(o.stop, b.t > o.created ? b.o : o.stop), 'buy', fees.slippageBps); liq = 'taker'; }
          if (o.side === 'sell' && b.l <= o.stop) { fill = slip(Math.min(o.stop, b.t > o.created ? b.o : o.stop), 'sell', fees.slippageBps); liq = 'taker'; }
        }
        if (fill == null) continue;
        executeResting(o, fill, liq, Math.max(o.created, Math.min(Date.now(), b.t)), fees);
        break;
      }
    }
  }
}

function executeResting(o: any, price: number, liq: 'maker' | 'taker', t: number, fees: FeeModel) {
  try {
    atx(() => {
      let qty = o.qty;
      if (o.reduce_only) {
        const p = adb.prepare('SELECT qty FROM positions WHERE account_id = ? AND symbol = ?').get(o.account_id, o.symbol) as any;
        const cur = p?.qty ?? 0;
        const opposite = (o.side === 'sell' && cur > 0) || (o.side === 'buy' && cur < 0);
        if (!opposite) { adb.prepare("UPDATE orders SET status = 'cancelled', reason = 'no position', updated = ? WHERE id = ?").run(Date.now(), o.id); return; }
        qty = Math.min(qty, Math.abs(cur));
      }
      const { fee } = applyFill(o.account_id, o.symbol, o.side, qty, price, liq, o.id, t, fees);
      adb.prepare("UPDATE orders SET status = 'filled', fill_price = ?, fee = ?, qty = ?, updated = ? WHERE id = ?").run(price, fee, qty, Date.now(), o.id);
      if (o.oco_group) adb.prepare("UPDATE orders SET status = 'cancelled', reason = 'oco', updated = ? WHERE oco_group = ? AND id != ? AND status = 'open'").run(Date.now(), o.oco_group, o.id);
      if (!o.reduce_only && (o.tp != null || o.sl != null)) attachBrackets(o.account_id, o.id, o.symbol, o.side, qty, o.tp, o.sl, t);
    });
  } catch (e) { log('execute failed', o.id, String(e)); }
}

/** Funding, liquidation checks and equity snapshots for manual accounts. */
export async function maintain(snapshot: boolean) {
  const accs = adb.prepare("SELECT id, cash, initial, fees, status, kind FROM accounts WHERE kind = 'manual' AND status = 'active'").all() as unknown as Acc[];
  const allPos = adb.prepare("SELECT p.* FROM positions p JOIN accounts a ON a.id = p.account_id WHERE a.kind = 'manual' AND a.status = 'active'").all() as unknown as Pos[];
  const mk = await marks(allPos.map((p) => p.symbol));
  const now = Date.now();
  for (const acc of accs) {
    const fees = normFees(JSON.parse(acc.fees));
    const pos = allPos.filter((p) => p.account_id === acc.id);
    // real funding on perpetuals
    if (fees.funding) {
      for (const p of pos) {
        const sym = resolveSymbol(p.symbol);
        if (sym?.exchange !== 'BINANCE_FUTURES' || now - p.funding_checked < 60_000) continue;
        try {
          const evs = await fundingSince(sym, Math.max(p.funding_checked, p.opened));
          atx(() => {
            for (const ev of evs) {
              const amount = -p.qty * ev.mark * ev.rate;
              adb.prepare('INSERT INTO funding (account_id, symbol, t, rate, amount) VALUES (?, ?, ?, ?, ?)').run(acc.id, p.symbol, ev.time, ev.rate, amount);
              adb.prepare('UPDATE accounts SET cash = cash + ? WHERE id = ?').run(amount, acc.id);
              adb.prepare('UPDATE positions SET funding = funding + ? WHERE account_id = ? AND symbol = ?').run(amount, acc.id, p.symbol);
              acc.cash += amount;
            }
            adb.prepare('UPDATE positions SET funding_checked = ? WHERE account_id = ? AND symbol = ?').run(evs.length ? evs[evs.length - 1].time : now - 60_000, acc.id, p.symbol);
          });
        } catch (e) { log('funding failed', p.symbol, String(e)); }
      }
    }
    const val = valuation(acc, pos, mk);
    // liquidation: equity exhausted
    if (pos.length && val.equity <= val.marginUsed * 0.05) {
      log('liquidating account', acc.id, val.equity);
      atx(() => {
        for (const p of val.positions) applyFill(acc.id, p.symbol, p.qty > 0 ? 'sell' : 'buy', Math.abs(p.qty), slip(p.mark, p.qty > 0 ? 'sell' : 'buy', fees.slippageBps), 'taker', null, now, fees);
        adb.prepare("UPDATE orders SET status = 'cancelled', reason = 'liquidation', updated = ? WHERE account_id = ? AND status = 'open'").run(now, acc.id);
      });
    }
    if (snapshot) {
      const fresh = account(acc.id);
      const v = valuation(fresh, positions(acc.id), mk);
      adb.prepare('INSERT OR REPLACE INTO equity (account_id, t, equity, cash, upnl) VALUES (?, ?, ?, ?, ?)').run(acc.id, Math.floor(now / 60_000) * 60_000, v.equity, v.cash, v.upnl);
    }
  }
}

export async function accountState(accId: string) {
  const acc = account(accId);
  const pos = positions(accId);
  const mk = await marks(pos.map((p) => p.symbol));
  const val = valuation(acc, pos, mk);
  const orders = adb.prepare("SELECT * FROM orders WHERE account_id = ? AND status = 'open' ORDER BY created DESC").all(accId);
  const tot = adb.prepare('SELECT COALESCE(SUM(fee),0) fees, COALESCE(SUM(realized),0) realized, COUNT(*) n FROM fills WHERE account_id = ?').get(accId) as any;
  const fund = adb.prepare('SELECT COALESCE(SUM(amount),0) a FROM funding WHERE account_id = ?').get(accId) as any;
  return {
    equity: val.equity, cash: val.cash, upnl: val.upnl, marginUsed: val.marginUsed, freeMargin: val.freeMargin,
    exposure: val.exposure, leverageUsed: val.leverageUsed, returnPct: ((val.equity - acc.initial) / acc.initial) * 100,
    realized: tot.realized, feesPaid: tot.fees, funding: fund.a, fills: tot.n,
    positions: val.positions, orders,
  };
}
