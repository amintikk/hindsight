const nf = (d: number) => new Intl.NumberFormat('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const cache = new Map<number, Intl.NumberFormat>();
const f = (d: number) => { let x = cache.get(d); if (!x) { x = nf(d); cache.set(d, x); } return x; };

export function money(v: number | null | undefined, d = 2): string {
  if (v == null || !Number.isFinite(v)) return '—';
  const abs = Math.abs(v);
  const s = abs >= 1e9 ? `${f(2).format(abs / 1e9)}B` : abs >= 1e6 ? `${f(2).format(abs / 1e6)}M` : f(d).format(abs);
  return (v < 0 ? '−' : '') + s;
}

export function signedMoney(v: number | null | undefined, d = 2): string {
  if (v == null || !Number.isFinite(v)) return '—';
  return (v > 0 ? '+' : '') + money(v, d);
}

export function pct(v: number | null | undefined, d = 2, signed = false): string {
  if (v == null || !Number.isFinite(v)) return '—';
  return (signed && v > 0 ? '+' : v < 0 ? '−' : '') + f(d).format(Math.abs(v)) + '%';
}

export function num(v: number | null | undefined, d = 2): string {
  if (v == null || !Number.isFinite(v)) return '—';
  return (v < 0 ? '−' : '') + f(d).format(Math.abs(v));
}

export function price(v: number | null | undefined, mintick?: number): string {
  if (v == null || !Number.isFinite(v)) return '—';
  let d = 2;
  if (mintick && mintick > 0) d = Math.min(10, Math.max(0, Math.round(-Math.log10(mintick))));
  else if (Math.abs(v) < 1) d = 6;
  else if (Math.abs(v) < 100) d = 4;
  return f(d).format(v);
}

export function qty(v: number): string {
  if (!Number.isFinite(v)) return '—';
  const d = v >= 100 ? 2 : v >= 1 ? 4 : 6;
  return f(d).format(v).replace(/\.?0+$/, '');
}

export function date(t: number | null | undefined, withTime = false): string {
  if (t == null) return '—';
  const d = new Date(t);
  const opts: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' };
  if (withTime) Object.assign(opts, { hour: '2-digit', minute: '2-digit', hour12: false });
  return new Intl.DateTimeFormat('en-GB', opts).format(d);
}

export function duration(ms: number): string {
  const m = ms / 60000;
  if (m < 60) return `${Math.round(m)}m`;
  const h = m / 60;
  if (h < 48) return `${Math.round(h)}h`;
  const d = h / 24;
  if (d < 60) return `${Math.round(d)}d`;
  return `${(d / 30.44).toFixed(1)}mo`;
}

export function tone(v: number | null | undefined): '' | 'up' | 'down' {
  if (v == null || !Number.isFinite(v) || v === 0) return '';
  return v > 0 ? 'up' : 'down';
}

export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
