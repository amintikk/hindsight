export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Simple FIFO semaphore with optional minimum spacing between task starts. */
export class Limiter {
  private active = 0;
  private queue: (() => void)[] = [];
  private lastStart = 0;
  private max: number;
  private spacingMs: number;
  constructor(max: number, spacingMs = 0) { this.max = max; this.spacingMs = spacingMs; }
  async run<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.max) await new Promise<void>((r) => this.queue.push(r));
    this.active++;
    try {
      if (this.spacingMs) {
        const wait = this.lastStart + this.spacingMs - Date.now();
        if (wait > 0) await sleep(wait);
        this.lastStart = Date.now();
      }
      return await fn();
    } finally {
      this.active--;
      this.queue.shift()?.();
    }
  }
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

const UA = 'Hindsight/1.0 (+https://hindsight.aminox.dev)';

export async function fetchJson<T = any>(url: string, opts: { retries?: number; timeoutMs?: number; limiter?: Limiter } = {}): Promise<T> {
  const { retries = 4, timeoutMs = 20_000, limiter } = opts;
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const doFetch = async () => {
        const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
        if (res.status === 429 || res.status === 418 || res.status >= 500) {
          const ra = Number(res.headers.get('retry-after'));
          throw Object.assign(new HttpError(res.status, `HTTP ${res.status} for ${redact(url)}`), { retryAfter: Number.isFinite(ra) ? ra * 1000 : 0 });
        }
        if (!res.ok) throw new HttpError(res.status, `HTTP ${res.status} for ${redact(url)}: ${(await res.text()).slice(0, 200)}`);
        return (await res.json()) as T;
      };
      return limiter ? await limiter.run(doFetch) : await doFetch();
    } catch (e: any) {
      lastErr = e;
      if (e instanceof HttpError && e.status < 500 && e.status !== 429 && e.status !== 418) throw e;
      if (attempt === retries) break;
      await sleep(Math.max(e?.retryAfter || 0, 400 * 2 ** attempt));
    }
  }
  throw lastErr;
}

export async function fetchBuffer(url: string, opts: { timeoutMs?: number; limiter?: Limiter } = {}): Promise<Uint8Array | null> {
  const doFetch = async () => {
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const res = await fetch(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(opts.timeoutMs ?? 60_000) });
        if (res.status === 404) return null;
        if (!res.ok) throw new HttpError(res.status, `HTTP ${res.status}`);
        return new Uint8Array(await res.arrayBuffer());
      } catch (e) {
        if (attempt === 3) throw e;
        await sleep(500 * 2 ** attempt);
      }
    }
    return null;
  };
  return opts.limiter ? opts.limiter.run(doFetch) : doFetch();
}

function redact(u: string) { return u.replace(/(api[_-]?key|token)=[^&]+/gi, '$1=***'); }

/** Per-key mutex so concurrent requests for the same series share one download. */
export class KeyedMutex {
  private locks = new Map<string, Promise<void>>();
  async run<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.locks.get(key) ?? Promise.resolve();
    let release!: () => void;
    const cur = new Promise<void>((r) => (release = r));
    const chained = prev.then(() => cur);
    this.locks.set(key, chained);
    await prev;
    try { return await fn(); }
    finally { release(); if (this.locks.get(key) === chained) this.locks.delete(key); }
  }
}

export function log(...a: unknown[]) { console.log(new Date().toISOString(), ...a); }
