// Counts the variants of each strategy tried in this browser (code + inputs + properties +
// symbol + timeframe), and reports them to the server when a workspace key is connected, so the
// robustness report can deflate the Sharpe ratio by the number of tries.
import { app } from './state.svelte.ts';
import { acc } from './accounts.svelte.ts';

const KEY = 'hs.trials';
const MAX = 5000;

export function familyOf(source: string) {
  return /strategy\(\s*(?:title\s*=\s*)?["']([^"']+)/.exec(source)?.[1]?.trim() || 'untitled';
}

function hash(s: string) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

function read(): Record<string, string[]> {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { return {}; }
}

/** Inputs by title and properties of the strategy as it is configured now. */
export function currentVariant() {
  const inputs: Record<string, unknown> = {};
  for (const i of app.inputs) inputs[i.title ?? i.key] = app.inputValues[i.key] ?? i.defval;
  return { source: app.source, symbol: app.symbol.id, timeframe: app.tf, inputs, properties: { ...app.propValues } };
}

export function localTrials(source = app.source) {
  return read()[familyOf(source)]?.length ?? 0;
}

export function noteTrial() {
  const v = currentVariant();
  const fam = familyOf(v.source);
  const h = hash(JSON.stringify([v.source.trim(), v.inputs, v.properties, v.symbol, v.timeframe]));
  try {
    const all = read();
    const list = all[fam] ?? [];
    if (!list.includes(h)) { list.push(h); all[fam] = list.slice(-MAX); localStorage.setItem(KEY, JSON.stringify(all)); }
  } catch { /* storage unavailable: the server count (with a workspace key) still works */ }
  if (acc.key) {
    fetch('/api/v1/trials/record', { method: 'POST', headers: { 'content-type': 'application/json', 'x-workspace-key': acc.key }, body: JSON.stringify(v) }).catch(() => {});
  }
}
