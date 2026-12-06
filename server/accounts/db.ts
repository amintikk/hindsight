import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, readdirSync, renameSync, statSync, unlinkSync, chmodSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { config } from '../config.ts';
import { log } from '../util.ts';

mkdirSync(dirname(config.accountsDbPath), { recursive: true });
export const adb = new DatabaseSync(config.accountsDbPath);

adb.exec(`
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 10000;

CREATE TABLE IF NOT EXISTS workspaces (
  id TEXT PRIMARY KEY,
  key_hash TEXT NOT NULL UNIQUE,
  created INTEGER NOT NULL,
  last_seen INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS accounts (
  id TEXT PRIMARY KEY,
  workspace_id TEXT NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('manual', 'strategy')),
  initial REAL NOT NULL,
  cash REAL NOT NULL,
  fees TEXT NOT NULL,
  strategy TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  last_bar INTEGER,
  last_run INTEGER,
  error TEXT,
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS accounts_ws ON accounts(workspace_id);

CREATE TABLE IF NOT EXISTS positions (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  symbol TEXT NOT NULL,
  qty REAL NOT NULL,
  avg REAL NOT NULL,
  realized REAL NOT NULL DEFAULT 0,
  fees REAL NOT NULL DEFAULT 0,
  funding REAL NOT NULL DEFAULT 0,
  opened INTEGER NOT NULL,
  funding_checked INTEGER NOT NULL,
  PRIMARY KEY (account_id, symbol)
);

CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  symbol TEXT NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('buy', 'sell')),
  type TEXT NOT NULL CHECK (type IN ('market', 'limit', 'stop')),
  qty REAL NOT NULL,
  price REAL,
  stop REAL,
  tp REAL,
  sl REAL,
  reduce_only INTEGER NOT NULL DEFAULT 0,
  parent_id TEXT,
  oco_group TEXT,
  status TEXT NOT NULL,
  reason TEXT,
  fill_price REAL,
  fee REAL,
  created INTEGER NOT NULL,
  updated INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS orders_open ON orders(status, symbol);
CREATE INDEX IF NOT EXISTS orders_acc ON orders(account_id, created);

CREATE TABLE IF NOT EXISTS fills (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  order_id TEXT,
  symbol TEXT NOT NULL,
  side TEXT NOT NULL,
  qty REAL NOT NULL,
  price REAL NOT NULL,
  fee REAL NOT NULL,
  realized REAL NOT NULL,
  liquidity TEXT NOT NULL,
  t INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS fills_acc ON fills(account_id, t);

CREATE TABLE IF NOT EXISTS funding (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  symbol TEXT NOT NULL,
  t INTEGER NOT NULL,
  rate REAL NOT NULL,
  amount REAL NOT NULL
);

CREATE TABLE IF NOT EXISTS equity (
  account_id TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  t INTEGER NOT NULL,
  equity REAL NOT NULL,
  cash REAL NOT NULL,
  upnl REAL NOT NULL,
  PRIMARY KEY (account_id, t)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS forward_state (
  account_id TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  updated INTEGER NOT NULL,
  report TEXT,
  trades TEXT,
  position TEXT
);
`);

export function atx<T>(fn: () => T): T {
  adb.exec('BEGIN IMMEDIATE');
  try { const r = fn(); adb.exec('COMMIT'); return r; }
  catch (e) { adb.exec('ROLLBACK'); throw e; }
}

/** Daily consistent copy (VACUUM INTO + atomic rename), kept `retention` days. */
export function backupAccounts(retentionDays = 14) {
  const dir = config.backupDir;
  if (!dir || !existsSync(dir)) return;
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const tmp = join(dir, `.accounts-${stamp}.db.tmp`);
  const final = join(dir, `accounts-${stamp}.db`);
  try {
    adb.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
    // verify the copy opens and has the schema
    const check = new DatabaseSync(tmp, { readOnly: true });
    const ok = check.prepare("SELECT count(*) n FROM sqlite_master WHERE name IN ('workspaces','accounts','orders')").get() as any;
    const integrity = (check.prepare('PRAGMA quick_check').get() as any)?.quick_check;
    check.close();
    if (ok.n !== 3 || integrity !== 'ok') throw new Error(`backup verification failed (${integrity})`);
    chmodSync(tmp, 0o600);
    renameSync(tmp, final);
    const cutoff = Date.now() - retentionDays * 86_400_000;
    for (const f of readdirSync(dir)) {
      if (/^accounts-\d{8}T\d{6}Z\.db$/.test(f) && statSync(join(dir, f)).mtimeMs < cutoff) unlinkSync(join(dir, f));
    }
    log('accounts backup written', final);
  } catch (e) {
    try { unlinkSync(tmp); } catch {}
    log('accounts backup FAILED', String(e));
  }
}

export function lastBackupAge(): number | null {
  const dir = config.backupDir;
  if (!dir || !existsSync(dir)) return null;
  const files = readdirSync(dir).filter((f) => /^accounts-\d{8}T\d{6}Z\.db$/.test(f));
  if (!files.length) return null;
  return Date.now() - Math.max(...files.map((f) => statSync(join(dir, f)).mtimeMs));
}
