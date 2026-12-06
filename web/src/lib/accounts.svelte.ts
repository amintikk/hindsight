import type { Report } from '../../../shared/report.ts';
import type { Trade } from '../../../shared/types.ts';
import { toast } from './state.svelte.ts';

export interface Fees { makerPct: number; takerPct: number; slippageBps: number; leverage: number; allowShort: boolean; funding: boolean }
export interface AccountSummary {
  id: string; name: string; kind: 'manual' | 'strategy'; status: string; initialCapital: number; fees: Fees;
  equity: number; returnPct: number; positions?: number; spark?: number[]; error?: string; lastRun?: number;
  strategy?: { symbol: string; timeframe: string; startedAt: number; inputs?: Record<string, unknown> };
}
export interface Position { symbol: string; qty: number; avg: number; mark: number; upnl: number; pnlPct: number; notional: number; side: 'long' | 'short'; realized: number; fees: number; funding: number; opened: number }
export interface Order { id: string; symbol: string; side: 'buy' | 'sell'; type: 'market' | 'limit' | 'stop'; qty: number; price: number | null; stop: number | null; tp: number | null; sl: number | null; reduce_only: number; parent_id: string | null; status: string; created: number; fill_price?: number; fee?: number; reason?: string; updated: number }
export interface ManualState { equity: number; cash: number; upnl: number; marginUsed: number; freeMargin: number; exposure: number; leverageUsed: number; returnPct: number; realized: number; feesPaid: number; funding: number; fills: number; positions: Position[]; orders: Order[] }

export const FEE_PRESETS: { id: string; label: string; fees: Partial<Fees> }[] = [
  { id: 'binance-spot', label: 'Binance spot · 0.10 / 0.10 %', fees: { makerPct: 0.1, takerPct: 0.1, slippageBps: 2, leverage: 1, allowShort: false, funding: false } },
  { id: 'binance-futures', label: 'Binance futures · 0.02 / 0.05 %', fees: { makerPct: 0.02, takerPct: 0.05, slippageBps: 2, leverage: 10, allowShort: true, funding: true } },
  { id: 'coinbase', label: 'Coinbase Advanced · 0.40 / 0.60 %', fees: { makerPct: 0.4, takerPct: 0.6, slippageBps: 3, leverage: 1, allowShort: false, funding: false } },
  { id: 'bitstamp', label: 'Bitstamp · 0.30 / 0.40 %', fees: { makerPct: 0.3, takerPct: 0.4, slippageBps: 3, leverage: 1, allowShort: false, funding: false } },
  { id: 'zero', label: 'No costs', fees: { makerPct: 0, takerPct: 0, slippageBps: 0, leverage: 1, allowShort: true, funding: false } },
];

const KEY = 'hs.workspaceKey';
const read = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const write = (k: string, v: string | null) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} };

export const acc = $state({
  key: read(KEY),
  list: [] as AccountSummary[],
  selectedId: read('hs.account'),
  manual: null as ManualState | null,
  strategy: null as { report: Report | null; trades: Trade[]; updated: number | null } | null,
  history: null as { fills: any[]; orders: Order[]; funding: any[]; equity: { t: number; equity: number }[] } | null,
  open: false,
  deployOpen: false,
  loading: false,
});

export const selected = () => acc.list.find((a) => a.id === acc.selectedId) ?? null;

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api/v1${path}`, {
    method,
    headers: { 'content-type': 'application/json', ...(acc.key ? { 'x-workspace-key': acc.key } : {}) },
    body: body === undefined ? (method === 'GET' || method === 'DELETE' ? undefined : '{}') : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error ?? `HTTP ${res.status}`);
  return data as T;
}

export async function createWorkspace() {
  const r = await call<{ key: string }>('POST', '/workspaces', {});
  acc.key = r.key;
  write(KEY, r.key);
  await refreshList();
  return r.key;
}

export async function importKey(key: string) {
  const prev = acc.key;
  acc.key = key.trim();
  try { await refreshList(); write(KEY, acc.key); toast('Workspace connected'); }
  catch (e: any) { acc.key = prev; throw e; }
}

export function forgetKey() { acc.key = null; write(KEY, null); acc.list = []; select(null); }

export async function refreshList() {
  if (!acc.key) { acc.list = []; return; }
  acc.list = await call<AccountSummary[]>('GET', '/accounts');
  if (acc.selectedId && !acc.list.some((a) => a.id === acc.selectedId)) select(null);
}

export function select(id: string | null) {
  acc.selectedId = id;
  write('hs.account', id);
  acc.manual = null; acc.strategy = null; acc.history = null;
  if (id) refreshSelected();
}

export async function refreshSelected(withHistory = false) {
  const a = selected();
  if (!a || !acc.key) return;
  try {
    if (a.kind === 'manual') {
      const r = await call<{ state: ManualState } & AccountSummary>('GET', `/accounts/${a.id}`);
      acc.manual = r.state;
      a.equity = r.state.equity; a.returnPct = r.state.returnPct;
    } else {
      acc.strategy = await call('GET', `/accounts/${a.id}/report`);
      if (acc.strategy?.report) { a.equity = acc.strategy.report.finalEquity; a.returnPct = ((a.equity - a.initialCapital) / a.initialCapital) * 100; }
    }
    if (withHistory) acc.history = await call('GET', `/accounts/${a.id}/history?limit=1000`);
  } catch (e: any) { console.warn(e); }
}

export async function createAccount(body: unknown) {
  const a = await call<AccountSummary>('POST', '/accounts', body);
  await refreshList();
  select(a.id);
  return a;
}

export const placeOrder = (body: unknown) => call<Order>('POST', `/accounts/${acc.selectedId}/orders`, body);
export const cancelOrder = (id: string) => call('DELETE', `/accounts/${acc.selectedId}/orders/${id}`);
export const closePosition = (symbol: string, pct?: number) => call('POST', `/accounts/${acc.selectedId}/close`, { symbol, pct });
export const updateAccount = (id: string, body: unknown) => call('PATCH', `/accounts/${id}`, body);
export const resetAccount = (id: string) => call('POST', `/accounts/${id}/reset`, {});
export const archiveAccount = (id: string) => call('DELETE', `/accounts/${id}`);
