import type { Bar, Trade } from '../../shared/types.ts';

/** PineTS broker trades -> shared Trade shape. Open trades are marked to the last close. */
export function convertTrades(strategy: any, lastClose: number): Trade[] {
  const out: Trade[] = [];
  const map = (t: any, open: boolean): Trade => {
    const qty = Math.abs(Number(t.size ?? t.qty ?? 0));
    const side: 'long' | 'short' = Number(t.size ?? 0) < 0 ? 'short' : 'long';
    const dir = side === 'long' ? 1 : -1;
    const commission = Number(t.commission ?? 0);
    const pnl = open ? dir * qty * (lastClose - Number(t.entry_price)) - commission : Number(t.profit ?? 0);
    return {
      id: String(t.id ?? ''),
      side,
      qty,
      entryId: String(t.entry_id ?? ''),
      entryTime: Number(t.entry_time),
      entryPrice: Number(t.entry_price),
      exitId: open ? undefined : String(t.exit_id ?? ''),
      exitTime: open ? undefined : Number(t.exit_time),
      exitPrice: open ? undefined : Number(t.exit_price),
      open,
      pnl,
      commission,
      mae: Math.abs(Number(t.max_drawdown ?? 0)),
      mfe: Math.abs(Number(t.max_runup ?? 0)),
    };
  };
  for (const t of strategy?.closedtrades ?? []) out.push(map(t, false));
  for (const t of strategy?.opentrades ?? []) out.push(map(t, true));
  return out;
}

export function toKlines(bars: Bar[], tfMs: number) {
  return bars.map((b, i) => ({
    openTime: b.t, open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v,
    closeTime: i + 1 < bars.length ? bars[i + 1].t : b.t + tfMs,
  }));
}

export function packBars(bars: Bar[]): Float64Array {
  const a = new Float64Array(bars.length * 6);
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i], k = i * 6;
    a[k] = b.t; a[k + 1] = b.o; a[k + 2] = b.h; a[k + 3] = b.l; a[k + 4] = b.c; a[k + 5] = b.v;
  }
  return a;
}

export function unpackBars(a: Float64Array): Bar[] {
  const out: Bar[] = new Array(a.length / 6);
  for (let i = 0, k = 0; k < a.length; i++, k += 6) out[i] = { t: a[k], o: a[k + 1], h: a[k + 2], l: a[k + 3], c: a[k + 4], v: a[k + 5] };
  return out;
}
