import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import { config } from './config.ts';

mkdirSync(dirname(config.dbPath), { recursive: true });
export const db = new DatabaseSync(config.dbPath);

db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA synchronous = NORMAL;
PRAGMA temp_store = MEMORY;
PRAGMA cache_size = -65536;
PRAGMA busy_timeout = 10000;

CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT);

CREATE TABLE IF NOT EXISTS symbols (
  id TEXT PRIMARY KEY,
  exchange TEXT NOT NULL,
  ticker TEXT NOT NULL,
  base TEXT NOT NULL,
  quote TEXT NOT NULL,
  type TEXT NOT NULL,
  name TEXT,
  logo TEXT,
  rank INTEGER,
  mintick REAL,
  pricescale INTEGER,
  updated INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS series (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  symbol TEXT NOT NULL,
  tf TEXT NOT NULL,
  lo INTEGER,
  hi INTEGER,
  genesis INTEGER,
  last_access INTEGER,
  last_refresh INTEGER,
  UNIQUE(symbol, tf)
);

CREATE TABLE IF NOT EXISTS candles (
  sid INTEGER NOT NULL,
  t INTEGER NOT NULL,
  o REAL NOT NULL, h REAL NOT NULL, l REAL NOT NULL, c REAL NOT NULL, v REAL NOT NULL,
  PRIMARY KEY (sid, t)
) WITHOUT ROWID;
`);

export function getMeta(k: string): string | undefined {
  const r = db.prepare('SELECT v FROM meta WHERE k = ?').get(k) as { v: string } | undefined;
  return r?.v;
}
export function setMeta(k: string, v: string) {
  db.prepare('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v').run(k, v);
}

export function dbSizeBytes(): number {
  const pc = (db.prepare('PRAGMA page_count').get() as any).page_count as number;
  const fl = (db.prepare('PRAGMA freelist_count').get() as any).freelist_count as number;
  const ps = (db.prepare('PRAGMA page_size').get() as any).page_size as number;
  return (pc - fl) * ps;
}

export function dbFileBytes(): number {
  try { return statSync(config.dbPath).size; } catch { return 0; }
}

export function tx<T>(fn: () => T): T {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}
