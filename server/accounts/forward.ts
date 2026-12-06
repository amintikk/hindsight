// Strategy demo accounts: a Pine strategy forward-tested on live closed bars.
// On every newly closed bar the script re-runs over [start - warmup, last closed bar]
// with the account's costs; only trades opened after deployment count.

import { buildReport } from '../../shared/report.ts';
import { bucketStart, parseTf, tfMs } from '../../shared/timeframes.ts';
import { getCandles } from '../candles.ts';
import { runScript } from '../engine/pool.ts';
import { resolveSymbol } from '../universe.ts';
import { log } from '../util.ts';
import { adb } from './db.ts';
import { normFees } from './ledger.ts';

export interface StrategyConfig {
  source: string;
  symbol: string;
  timeframe: string;
  inputs?: Record<string, unknown>;
  properties?: Record<string, unknown>;
  startedAt: number;
  warmupBars: number;
  slippageTicks?: number;
}

let busy = false;

export function lastClosedBarOpen(tf: string, now = Date.now()) {
  const t = parseTf(tf);
  const cur = bucketStart(now, t);
  return cur - tfMs(t) < 0 ? 0 : bucketStart(cur - 1, t);
}

export async function runForward(accId: string, force = false) {
  const acc = adb.prepare("SELECT * FROM accounts WHERE id = ? AND kind = 'strategy'").get(accId) as any;
  if (!acc) return;
  const cfg = JSON.parse(acc.strategy) as StrategyConfig;
  const fees = normFees(JSON.parse(acc.fees));
  const closed = lastClosedBarOpen(cfg.timeframe);
  if (!force && acc.last_bar === closed) return;
  const span = tfMs(parseTf(cfg.timeframe));
  const sym = resolveSymbol(cfg.symbol);
  if (!sym) throw new Error(`Unknown symbol ${cfg.symbol}`);
  const t0 = Date.now();
  try {
    const props = {
      ...(cfg.properties ?? {}),
      initial_capital: acc.initial,
      commission_type: 'percent',
      commission_value: fees.takerPct,
      slippage: cfg.slippageTicks ?? 0,
    };
    const r = await runScript({
      source: cfg.source, symbol: cfg.symbol, timeframe: cfg.timeframe,
      from: Math.max(cfg.startedAt - cfg.warmupBars * span, closed - 400_000 * span), to: closed + span - 1,
      inputs: cfg.inputs, properties: props, includeTrades: true, includeCurve: false,
    });
    if (r.kind !== 'strategy') throw new Error('The script is not a strategy() script');
    const trades = (r.trades ?? []).filter((t: any) => t.entryTime >= cfg.startedAt);
    const bars = (await getCandles(sym, cfg.timeframe, { from: Math.max(cfg.startedAt, closed - 400_000 * span), to: closed }, { maxBars: 500_000 })).bars;
    const report = buildReport(bars, trades, acc.initial);
    const open = trades.filter((t: any) => t.open);
    adb.prepare(`INSERT INTO forward_state (account_id, updated, report, trades, position) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(account_id) DO UPDATE SET updated = excluded.updated, report = excluded.report, trades = excluded.trades, position = excluded.position`)
      .run(accId, Date.now(), JSON.stringify(report), JSON.stringify(trades), JSON.stringify(open));
    const eq = bars.length ? report.finalEquity : acc.initial;
    adb.prepare('INSERT OR REPLACE INTO equity (account_id, t, equity, cash, upnl) VALUES (?, ?, ?, ?, ?)').run(accId, closed, eq, eq - report.openPnl, report.openPnl);
    adb.prepare('UPDATE accounts SET last_bar = ?, last_run = ?, error = NULL, cash = ? WHERE id = ?').run(closed, Date.now(), eq - report.openPnl, accId);
    log('forward', accId, cfg.symbol, cfg.timeframe, trades.length, 'trades', Date.now() - t0, 'ms');
  } catch (e: any) {
    adb.prepare('UPDATE accounts SET last_run = ?, error = ? WHERE id = ?').run(Date.now(), String(e?.message ?? e).slice(0, 500), accId);
    log('forward failed', accId, String(e?.message ?? e));
  }
}

/** Run every strategy account whose bar closed since the last run, one at a time. */
export async function forwardTick() {
  if (busy) return;
  busy = true;
  try {
    const accs = adb.prepare("SELECT id, strategy, last_bar FROM accounts WHERE kind = 'strategy' AND status = 'active'").all() as any[];
    for (const a of accs) {
      try {
        const cfg = JSON.parse(a.strategy) as StrategyConfig;
        if (a.last_bar !== lastClosedBarOpen(cfg.timeframe)) await runForward(a.id);
      } catch (e) { log('forward tick', a.id, String(e)); }
    }
  } finally { busy = false; }
}
