// Trial counter: how many distinct variants of a strategy a workspace has evaluated.
// The more variants are tried, the more likely the best one looks good by luck, so the
// robustness report deflates its Sharpe ratio by this number (Bailey & López de Prado).
//
// A strategy "family" is the workspace + the strategy() title; a variant is a distinct
// combination of source, inputs, properties, symbol and timeframe (re-running the same
// variant on another period does not add a trial). Only requests that carry a workspace key
// are counted; anonymous callers can declare their own count with `trials`.

import { createHash } from 'node:crypto';
import { adb } from './accounts/db.ts';
import { authWorkspace } from './accounts/service.ts';

adb.exec(`
CREATE TABLE IF NOT EXISTS trials (
  workspace_id TEXT NOT NULL,
  family TEXT NOT NULL,
  variant TEXT NOT NULL,
  created INTEGER NOT NULL,
  PRIMARY KEY (workspace_id, family, variant)
) WITHOUT ROWID;
`);

const sha = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 32);
const sorted = (o: Record<string, unknown> | undefined) => JSON.stringify(Object.keys(o ?? {}).sort().map((k) => [k, o![k]]));

export function familyOf(source: string) {
  return /strategy\(\s*(?:title\s*=\s*)?["']([^"']+)/.exec(source)?.[1]?.trim() || 'untitled';
}

/** Workspace id for an optional key; invalid or missing keys simply disable counting. */
export function workspaceOf(key: string | undefined | null): string | null {
  if (!key) return null;
  try { return authWorkspace(key); } catch { return null; }
}

export interface Variant {
  source: string; symbol: string; timeframe: string;
  inputs?: Record<string, unknown>; properties?: Record<string, unknown>;
}

export function recordTrials(ws: string | null, variants: Variant[]) {
  if (!ws || !variants.length) return;
  const st = adb.prepare('INSERT OR IGNORE INTO trials (workspace_id, family, variant, created) VALUES (?, ?, ?, ?)');
  const now = Date.now();
  for (const v of variants) {
    const src = v.source.replace(/[ \t]+$/gm, '').trim();
    st.run(ws, familyOf(v.source), sha([src, sorted(v.inputs), sorted(v.properties), v.symbol, v.timeframe].join('\u0000')), now);
  }
}

export function countTrials(ws: string | null, source: string): number {
  if (!ws) return 0;
  const r = adb.prepare('SELECT COUNT(*) AS n FROM trials WHERE workspace_id = ? AND family = ?').get(ws, familyOf(source)) as { n: number };
  return r.n;
}
