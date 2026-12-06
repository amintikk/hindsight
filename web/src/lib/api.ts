import type { SymbolInfo } from '../../../shared/types.ts';
import { acc } from './accounts.svelte.ts';

const jsonHeaders = () => ({ 'content-type': 'application/json', ...(acc.key ? { 'x-workspace-key': acc.key } : {}) });

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error ?? `HTTP ${res.status}`);
  return body as T;
}

export const api = {
  symbols: (q: string, limit = 40, signal?: AbortSignal) =>
    req<SymbolInfo[]>(`/api/v1/symbols?q=${encodeURIComponent(q)}&limit=${limit}`, { signal }),
  symbol: (id: string) => req<SymbolInfo>(`/api/v1/symbols/${encodeURIComponent(id)}`),
  candles: (p: { symbol: string; tf: string; from?: number; to?: number; limit?: number }, signal?: AbortSignal) => {
    const q = new URLSearchParams({ symbol: p.symbol, tf: p.tf });
    if (p.from != null) q.set('from', String(p.from));
    if (p.to != null) q.set('to', String(p.to));
    if (p.limit != null) q.set('limit', String(p.limit));
    return req<{ symbol: string; timeframe: string; firstAvailable: number; next: number | null; bars: number[][] }>(`/api/v1/candles?${q}`, { signal });
  },
  validate: (source: string) => req<any>('/api/v1/validate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ source }) }),
  optimize: (body: unknown, signal?: AbortSignal) =>
    req<any>('/api/v1/optimize', { method: 'POST', headers: jsonHeaders(), body: JSON.stringify(body), signal }),
  robustness: (body: unknown, signal?: AbortSignal) =>
    req<any>('/api/v1/robustness', { method: 'POST', headers: jsonHeaders(), body: JSON.stringify(body), signal }),
  trials: (source: string) => req<{ family: string; count: number; counting: boolean }>('/api/v1/trials', { method: 'POST', headers: jsonHeaders(), body: JSON.stringify({ source }) }),
};
