import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { config } from '../config.ts';
import { resolveSymbol } from '../universe.ts';
import { adb, atx } from './db.ts';
import { accountState, cancelOrder, closePosition, LedgerError, marks, normFees, placeOrder, tradable, valuation, type FeeModel, type OrderInput } from './ledger.ts';
import { lastPrice } from './prices.ts';
import { runForward, type StrategyConfig } from './forward.ts';
import { parseTf, tfKey } from '../../shared/timeframes.ts';

const hash = (k: string) => createHash('sha256').update(k).digest('hex');

export class AuthError extends Error { status = 401; }

export function createWorkspace() {
  const key = 'hsk_' + randomBytes(24).toString('base64url');
  const id = randomUUID();
  const now = Date.now();
  adb.prepare('INSERT INTO workspaces (id, key_hash, created, last_seen) VALUES (?, ?, ?, ?)').run(id, hash(key), now, now);
  return { workspaceId: id, key };
}

export function authWorkspace(key: string | undefined | null): string {
  const k = String(key ?? '').trim().replace(/^Bearer\s+/i, '');
  if (!/^hsk_[\w-]{20,}$/.test(k)) throw new AuthError('Missing or invalid workspace key (create one with POST /api/v1/workspaces or create_workspace)');
  const w = adb.prepare('SELECT id FROM workspaces WHERE key_hash = ?').get(hash(k)) as any;
  if (!w) throw new AuthError('Unknown workspace key');
  adb.prepare('UPDATE workspaces SET last_seen = ? WHERE id = ?').run(Date.now(), w.id);
  return w.id;
}

function own(ws: string, accId: string) {
  const a = adb.prepare('SELECT * FROM accounts WHERE id = ? AND workspace_id = ?').get(accId, ws) as any;
  if (!a) throw Object.assign(new LedgerError('Account not found'), { status: 404 });
  return a;
}

function pub(a: any) {
  return {
    id: a.id, name: a.name, kind: a.kind, status: a.status, initialCapital: a.initial, currency: 'USD',
    fees: normFees(JSON.parse(a.fees)), created: a.created, lastRun: a.last_run ?? undefined, error: a.error ?? undefined,
    strategy: a.strategy ? (({ source, ...rest }) => ({ ...rest, sourceLength: source.length }))(JSON.parse(a.strategy)) : undefined,
  };
}

export interface CreateAccountInput {
  name?: string;
  kind?: 'manual' | 'strategy';
  initialCapital?: number;
  fees?: Partial<FeeModel>;
  strategy?: { source: string; symbol: string; timeframe: string; inputs?: Record<string, unknown>; properties?: Record<string, unknown>; warmupBars?: number };
}

export async function createAccount(ws: string, p: CreateAccountInput) {
  const n = (adb.prepare("SELECT COUNT(*) n FROM accounts WHERE workspace_id = ? AND status != 'archived'").get(ws) as any).n;
  if (n >= config.maxAccountsPerWorkspace) throw new LedgerError(`At most ${config.maxAccountsPerWorkspace} accounts per workspace`);
  const kind = p.kind === 'strategy' ? 'strategy' : 'manual';
  const initial = Number(p.initialCapital ?? 10_000);
  if (!(initial >= 10 && initial <= 1e9)) throw new LedgerError('initialCapital must be between 10 and 1,000,000,000');
  const fees = normFees(p.fees);
  let strategy: StrategyConfig | null = null;
  if (kind === 'strategy') {
    const s = p.strategy;
    if (!s?.source || !s.symbol || !s.timeframe) throw new LedgerError('Strategy accounts need strategy.source, strategy.symbol and strategy.timeframe');
    if (!/^\s*strategy\s*\(/m.test(s.source)) throw new LedgerError('The script must declare strategy()');
    const sym = resolveSymbol(s.symbol);
    if (!sym) throw new LedgerError(`Unknown symbol ${s.symbol}`);
    const price = await lastPrice(sym).catch(() => 0);
    const ticks = price && sym.mintick ? Math.round((price * fees.slippageBps / 10_000) / sym.mintick) : 0;
    strategy = { source: s.source, symbol: sym.id, timeframe: tfKey(parseTf(s.timeframe)), inputs: s.inputs, properties: s.properties, startedAt: Date.now(), warmupBars: Math.min(Math.max(Number(s.warmupBars ?? 1000), 50), 20_000), slippageTicks: ticks };
  }
  const id = randomUUID();
  const name = String(p.name ?? (kind === 'strategy' ? 'Strategy demo' : 'Demo account')).slice(0, 60);
  adb.prepare('INSERT INTO accounts (id, workspace_id, name, kind, initial, cash, fees, strategy, status, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, ws, name, kind, initial, initial, JSON.stringify(fees), strategy ? JSON.stringify(strategy) : null, 'active', Date.now());
  adb.prepare('INSERT INTO equity (account_id, t, equity, cash, upnl) VALUES (?, ?, ?, ?, 0)').run(id, Date.now(), initial, initial);
  if (strategy) runForward(id, true).catch(() => {});
  return pub(own(ws, id));
}

export async function listAccounts(ws: string) {
  const rows = adb.prepare("SELECT * FROM accounts WHERE workspace_id = ? AND status != 'archived' ORDER BY created").all(ws) as any[];
  const pos = adb.prepare("SELECT p.* FROM positions p JOIN accounts a ON a.id = p.account_id WHERE a.workspace_id = ?").all(ws) as any[];
  const mk = await marks(pos.map((p) => p.symbol));
  return rows.map((a) => {
    let eq: number;
    if (a.kind === 'manual') eq = valuation(a, pos.filter((p) => p.account_id === a.id), mk).equity;
    else eq = (adb.prepare('SELECT equity FROM equity WHERE account_id = ? ORDER BY t DESC LIMIT 1').get(a.id) as any)?.equity ?? a.initial;
    const spark = (adb.prepare('SELECT equity FROM (SELECT t, equity FROM equity WHERE account_id = ? ORDER BY t DESC LIMIT 120) ORDER BY t').all(a.id) as any[]).map((r) => r.equity);
    return { ...pub(a), equity: eq, returnPct: ((eq - a.initial) / a.initial) * 100, positions: pos.filter((p) => p.account_id === a.id).length, spark };
  });
}

export async function getAccount(ws: string, id: string) {
  const a = own(ws, id);
  if (a.kind === 'manual') return { ...pub(a), state: await accountState(id) };
  const st = adb.prepare('SELECT * FROM forward_state WHERE account_id = ?').get(id) as any;
  const report = st?.report ? JSON.parse(st.report) : null;
  return {
    ...pub(a),
    state: {
      equity: report?.finalEquity ?? a.initial, returnPct: report ? ((report.finalEquity - a.initial) / a.initial) * 100 : 0,
      openPnl: report?.openPnl ?? 0, openTrades: st?.position ? JSON.parse(st.position) : [], updated: st?.updated ?? null,
    },
  };
}

export function strategyReport(ws: string, id: string) {
  const a = own(ws, id);
  if (a.kind !== 'strategy') throw new LedgerError('Not a strategy account');
  const st = adb.prepare('SELECT * FROM forward_state WHERE account_id = ?').get(id) as any;
  return { report: st?.report ? JSON.parse(st.report) : null, trades: st?.trades ? JSON.parse(st.trades) : [], updated: st?.updated ?? null, source: JSON.parse(a.strategy).source };
}

export function history(ws: string, id: string, limit = 500) {
  own(ws, id);
  const lim = Math.min(Math.max(limit, 1), 5000);
  return {
    fills: adb.prepare('SELECT * FROM fills WHERE account_id = ? ORDER BY t DESC LIMIT ?').all(id, lim),
    orders: adb.prepare("SELECT * FROM orders WHERE account_id = ? AND status != 'open' ORDER BY updated DESC LIMIT ?").all(id, lim),
    funding: adb.prepare('SELECT * FROM funding WHERE account_id = ? ORDER BY t DESC LIMIT ?').all(id, lim),
    equity: adb.prepare('SELECT t, equity, cash, upnl FROM equity WHERE account_id = ? ORDER BY t').all(id),
  };
}

export function updateAccount(ws: string, id: string, p: { name?: string; status?: string; fees?: Partial<FeeModel> }) {
  const a = own(ws, id);
  if (p.name) adb.prepare('UPDATE accounts SET name = ? WHERE id = ?').run(String(p.name).slice(0, 60), id);
  if (p.status && ['active', 'paused'].includes(p.status)) adb.prepare('UPDATE accounts SET status = ? WHERE id = ?').run(p.status, id);
  if (p.fees) adb.prepare('UPDATE accounts SET fees = ? WHERE id = ?').run(JSON.stringify(normFees({ ...JSON.parse(a.fees), ...p.fees })), id);
  return pub(own(ws, id));
}

export function archiveAccount(ws: string, id: string) {
  own(ws, id);
  adb.prepare("UPDATE accounts SET status = 'archived' WHERE id = ?").run(id);
  adb.prepare("UPDATE orders SET status = 'cancelled', reason = 'account archived', updated = ? WHERE account_id = ? AND status = 'open'").run(Date.now(), id);
  return { ok: true };
}

export function resetAccount(ws: string, id: string) {
  const a = own(ws, id);
  atx(() => {
    for (const t of ['positions', 'orders', 'fills', 'funding', 'equity', 'forward_state']) adb.prepare(`DELETE FROM ${t} WHERE account_id = ?`).run(id);
    adb.prepare('UPDATE accounts SET cash = initial, last_bar = NULL, error = NULL WHERE id = ?').run(id);
    if (a.strategy) {
      const s = JSON.parse(a.strategy);
      s.startedAt = Date.now();
      adb.prepare('UPDATE accounts SET strategy = ? WHERE id = ?').run(JSON.stringify(s), id);
    }
    adb.prepare('INSERT INTO equity (account_id, t, equity, cash, upnl) VALUES (?, ?, ?, ?, 0)').run(id, Date.now(), a.initial, a.initial);
  });
  if (a.kind === 'strategy') runForward(id, true).catch(() => {});
  return pub(own(ws, id));
}

export async function order(ws: string, id: string, o: OrderInput) { own(ws, id); tradable(o.symbol); return placeOrder(id, o); }
export function cancel(ws: string, id: string, oid: string) { own(ws, id); return cancelOrder(id, oid); }
export async function close(ws: string, id: string, symbol: string, pct?: number) { own(ws, id); return closePosition(id, resolveSymbol(symbol)?.id ?? symbol, pct); }
