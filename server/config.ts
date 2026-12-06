import { resolve } from 'node:path';

const env = process.env;

export const config = {
  port: Number(env.PORT ?? 8080),
  host: env.HOST ?? '0.0.0.0',
  dbPath: resolve(env.DB_PATH ?? 'data/hindsight.db'),
  /** Demo accounts: user data, NOT regenerable (backed up daily to BACKUP_DIR). */
  accountsDbPath: resolve(env.ACCOUNTS_DB_PATH ?? 'data/accounts.db'),
  backupDir: env.BACKUP_DIR ? resolve(env.BACKUP_DIR) : '',
  maxAccountsPerWorkspace: Number(env.MAX_ACCOUNTS ?? 20),
  publicUrl: env.PUBLIC_URL ?? 'https://hindsight.aminox.dev',
  /** Soft cap for the candle cache; fine-grained series are evicted first. */
  cacheCapBytes: Number(env.CACHE_CAP_GB ?? 5) * 1024 ** 3,
  /** Server-side backtests (API / MCP). */
  engineWorkers: Number(env.ENGINE_WORKERS ?? 2),
  engineTimeoutMs: Number(env.ENGINE_TIMEOUT_MS ?? 90_000),
  maxBacktestBars: Number(env.MAX_BACKTEST_BARS ?? 500_000),
  maxCandlesPerRequest: Number(env.MAX_CANDLES_PER_REQUEST ?? 50_000),
  maxOptimizeRuns: Number(env.MAX_OPTIMIZE_RUNS ?? 200),
  webDist: resolve(env.WEB_DIST ?? 'dist'),
};
