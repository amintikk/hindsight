// Timeframes in Pine / Vela canonical notation: bare minutes ("1", "45", "240"),
// "1D"/"D", "W", "1M"/"M", optionally with a multiplier ("2D", "3M").
// Seconds-based timeframes are not served (no free source has them historically).

export type TfUnit = 'm' | 'D' | 'W' | 'M';
export interface Tf { n: number; unit: TfUnit }

const MIN = 60_000;
const DAY = 86_400_000;

export function parseTf(raw: string): Tf {
  const s = String(raw).trim();
  // Accept friendly aliases too: 1m 5m 1h 4h 1d 1w 1mo
  let m = /^(\d+)?\s*(m|min|h|d|w|mo|M|D|W)?$/i.exec(s);
  if (!m) throw new Error(`Invalid timeframe "${raw}"`);
  const n = m[1] ? parseInt(m[1], 10) : 1;
  const u = m[2];
  if (!u) return check({ n, unit: 'm' });
  if (u === 'M' || u.toLowerCase() === 'mo') return check({ n, unit: 'M' });
  if (u === 'm' || u.toLowerCase() === 'min') return check({ n, unit: 'm' });
  const l = u.toLowerCase();
  if (l === 'h') return check({ n: n * 60, unit: 'm' });
  if (l === 'd') return check({ n, unit: 'D' });
  if (l === 'w') return check({ n, unit: 'W' });
  throw new Error(`Invalid timeframe "${raw}"`);
}

function check(t: Tf): Tf {
  if (!Number.isFinite(t.n) || t.n < 1) throw new Error('Invalid timeframe multiplier');
  if (t.unit === 'm' && t.n > 1440 * 7) throw new Error('Minute timeframe too large');
  return t;
}

/** Canonical string: "1", "60", "1D", "1W", "1M". */
export function tfKey(t: Tf | string): string {
  const x = typeof t === 'string' ? parseTf(t) : t;
  if (x.unit === 'm') {
    if (x.n % 1440 === 0) return `${x.n / 1440}D`;
    return String(x.n);
  }
  return `${x.n}${x.unit}`;
}

/** Approximate duration in ms (exact for minute/day/week units). */
export function tfMs(t: Tf | string): number {
  const x = typeof t === 'string' ? parseTf(t) : t;
  switch (x.unit) {
    case 'm': return x.n * MIN;
    case 'D': return x.n * DAY;
    case 'W': return x.n * 7 * DAY;
    case 'M': return x.n * 30.436875 * DAY;
  }
}

/** Human label used in the UI: 1m, 15m, 1h, 4h, 1D, 1W, 1M. */
export function tfLabel(t: Tf | string): string {
  const x = typeof t === 'string' ? parseTf(t) : t;
  if (x.unit === 'm') {
    if (x.n % 1440 === 0) return `${x.n / 1440}D`;
    if (x.n % 60 === 0) return `${x.n / 60}h`;
    return `${x.n}m`;
  }
  return `${x.n}${x.unit}`;
}

/** Start (open time) of the bucket containing `t` (UTC). Weeks start Monday like Binance. */
export function bucketStart(t: number, tf: Tf): number {
  switch (tf.unit) {
    case 'm': {
      const size = tf.n * MIN;
      return Math.floor(t / size) * size;
    }
    case 'D': {
      const size = tf.n * DAY;
      return Math.floor(t / size) * size;
    }
    case 'W': {
      // 1970-01-05 was a Monday
      const monday0 = 4 * DAY;
      const size = tf.n * 7 * DAY;
      return Math.floor((t - monday0) / size) * size + monday0;
    }
    case 'M': {
      const d = new Date(t);
      const months = d.getUTCFullYear() * 12 + d.getUTCMonth();
      const b = Math.floor(months / tf.n) * tf.n;
      return Date.UTC(Math.floor(b / 12), b % 12, 1);
    }
  }
}

/** Open time of the bucket after the one starting at `start`. */
export function nextBucket(start: number, tf: Tf): number {
  if (tf.unit === 'M') {
    const d = new Date(start);
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + tf.n, 1);
  }
  return start + tfMs(tf);
}

/** Is `fine` an exact divisor of `coarse` so that coarse bars can be aggregated from fine ones? */
export function canAggregate(fine: Tf, coarse: Tf): boolean {
  const fm = fine.unit === 'm' ? fine.n : fine.unit === 'D' ? fine.n * 1440 : fine.unit === 'W' ? fine.n * 10080 : NaN;
  if (coarse.unit === 'M') return fine.unit === 'D' && fine.n === 1 || fine.unit === 'm' && 1440 % fine.n === 0;
  if (fine.unit === 'M') return false;
  const cm = coarse.unit === 'm' ? coarse.n : coarse.unit === 'D' ? coarse.n * 1440 : coarse.n * 10080;
  if (coarse.unit === 'W') {
    // weekly buckets align to Monday: daily or any divisor of a day works
    return fine.unit === 'm' ? 1440 % fine.n === 0 : fine.unit === 'D' ? fine.n === 1 : fine.n <= coarse.n && coarse.n % fine.n === 0;
  }
  return Number.isFinite(fm) && cm >= fm && cm % fm === 0;
}

export function tfMinutes(t: Tf): number {
  return t.unit === 'm' ? t.n : t.unit === 'D' ? t.n * 1440 : t.unit === 'W' ? t.n * 10080 : t.n * 43830;
}

export const UI_TIMEFRAMES = ['1', '5', '15', '30', '60', '240', '1D', '1W', '1M'];
