// 3-month US Treasury bill rate (FRED DTB3, secondary market, % per year, business days).
// Used as the cash benchmark of the robustness report. Cached in the meta table for a day;
// if FRED is unreachable the last cached copy is used, and without one the check is skipped.

import { getMeta, setMeta } from '../db.ts';
import { log } from '../util.ts';

const URL = 'https://fred.stlouisfed.org/graph/fredgraph.csv?id=DTB3';
const KEY = 'tbill:DTB3';
const DAY = 86_400_000;

let mem: { at: number; days: number[]; rates: number[] } | null = null;

function parse(csv: string) {
  const days: number[] = [], rates: number[] = [];
  for (const line of csv.split('\n').slice(1)) {
    const [d, v] = line.trim().split(',');
    if (!d || !v || v === '.') continue;
    const t = Date.parse(`${d}T00:00:00Z`), r = Number(v);
    if (Number.isFinite(t) && Number.isFinite(r)) { days.push(t); rates.push(r); }
  }
  return { days, rates };
}

async function load() {
  if (mem && Date.now() - mem.at < DAY) return mem;
  const cached = getMeta(KEY);
  const c = cached ? JSON.parse(cached) as { at: number; days: number[]; rates: number[] } : null;
  if (c && Date.now() - c.at < DAY) return (mem = c);
  try {
    const res = await fetch(URL, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { days, rates } = parse(await res.text());
    if (days.length < 1000) throw new Error('unexpected DTB3 file');
    mem = { at: Date.now(), days, rates };
    setMeta(KEY, JSON.stringify(mem));
    return mem;
  } catch (e) {
    log('tbill fetch failed', String(e));
    return (mem = c);
  }
}

/**
 * Growth of cash held in 3-month T-bills from `from` to `to` (ms): each calendar day accrues the
 * previous business day's rate / 365, compounded. Returns null when the series is unavailable.
 */
export async function tbillGrowth(from: number, to: number): Promise<{ returnPct: number; avgRatePct: number } | null> {
  const s = await load();
  if (!s || !s.days.length || to <= from) return null;
  let j = 0, g = 1, sum = 0, n = 0;
  for (let d = Math.floor(from / DAY) * DAY; d < to; d += DAY) {
    while (j + 1 < s.days.length && s.days[j + 1] < d) j++;
    if (s.days[j] >= d) continue; // before the series starts
    const r = s.rates[j];
    g *= 1 + r / 100 / 365;
    sum += r; n++;
  }
  return n ? { returnPct: (g - 1) * 100, avgRatePct: sum / n } : null;
}
