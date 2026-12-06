import Fastify from 'fastify';
import compress from '@fastify/compress';
import fstatic from '@fastify/static';
import rateLimit from '@fastify/rate-limit';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { config } from './config.ts';
import { loadFromDb, refreshDelisted, refreshUniverse, symbolCount } from './universe.ts';
import { CandleError, evictIfNeeded } from './candles.ts';
import { queueDepth, startPool } from './engine/pool.ts';
import { createMcpServer } from './mcp.ts';
import { PINE_GUIDE } from './guide.ts';
import { openapi } from './openapi.ts';
import * as svc from './services.ts';
import { backtestCarry } from './carry.ts';
import { robustnessReport } from './robustness.ts';
import { countTrials, familyOf, recordTrials, workspaceOf } from './trials.ts';
import { dbFileBytes } from './db.ts';
import { log } from './util.ts';
import * as acct from './accounts/service.ts';
import { matchOnce, maintain } from './accounts/ledger.ts';
import { forwardTick } from './accounts/forward.ts';
import { backupAccounts, lastBackupAge } from './accounts/db.ts';

const app = Fastify({ logger: false, trustProxy: true, bodyLimit: 1_000_000 });

const clientIp = (req: any) => (req.headers['cf-connecting-ip'] as string) || req.ip;

await app.register(compress, { global: true, threshold: 1024 });
await app.register(rateLimit, { global: true, max: 600, timeWindow: '1 minute', keyGenerator: clientIp });

const heavy = { config: { rateLimit: { max: 40, timeWindow: '1 minute', keyGenerator: clientIp } } };

app.setErrorHandler((err: any, _req, reply) => {
  const status = err.statusCode && err.statusCode < 500 ? err.statusCode
    : err.status && err.status < 500 ? err.status
    : err instanceof CandleError ? (err.code === 'unknown_symbol' ? 404 : 400)
    : /busy/i.test(err.message) ? 503
    : /Invalid|transpile|Undeclared|Unexpected|too large|parameters|exceeded|not a function|Cannot/i.test(err.message) ? 400 : 500;
  if (status >= 500) log('error', err?.stack ?? err);
  reply.code(status).send({ error: err.message ?? String(err), code: err.code });
});

// ---------------------------------------------------------------- REST
app.get('/api/v1/health', async () => ({ ok: true, symbols: symbolCount(), engine: queueDepth(), cacheBytes: dbFileBytes(), limits: svc.LIMITS() }));

app.get('/api/v1/symbols', async (req: any) => {
  const { q = '', limit, exchange, type, delisted } = req.query;
  return svc.symbols(q, Math.min(Number(limit) || 30, 200), exchange, type, delisted === 'true' || delisted === '1');
});

app.get('/api/v1/symbols/:id', async (req: any) => svc.symbolOrThrow(decodeURIComponent(req.params.id)));

app.get('/api/v1/candles', async (req: any, reply) => {
  const { symbol, tf, timeframe, from, to, limit } = req.query;
  if (!symbol || !(tf || timeframe)) throw Object.assign(new Error('symbol and tf are required'), { statusCode: 400 });
  const r = await svc.candles({ symbol, timeframe: tf ?? timeframe, from, to, limit: limit ? Number(limit) : undefined });
  const past = to && svc.parseTime(to)! < Date.now() - 86_400_000;
  reply.header('cache-control', past ? 'public, max-age=3600' : 'no-store');
  return r;
});

const optWs = (req: any) => workspaceOf((req.headers['x-workspace-key'] as string) || (req.headers.authorization as string));
app.post('/api/v1/backtest', heavy, async (req: any) => svc.backtest(req.body ?? {}, optWs(req)));
app.post('/api/v1/robustness', { config: { rateLimit: { max: 4, timeWindow: '1 minute', keyGenerator: clientIp } } }, async (req: any) => robustnessReport(req.body ?? {}, optWs(req)));
app.post('/api/v1/trials', async (req: any) => {
  const ws = optWs(req), source = String(req.body?.source ?? '');
  return { family: familyOf(source), count: countTrials(ws, source), counting: !!ws };
});
app.post('/api/v1/trials/record', async (req: any) => {
  const ws = acct.authWorkspace((req.headers['x-workspace-key'] as string) || (req.headers.authorization as string));
  const b = req.body ?? {};
  const sym = svc.symbolOrThrow(String(b.symbol ?? ''));
  if (!b.source || !b.timeframe) throw Object.assign(new Error('source, symbol and timeframe are required'), { statusCode: 400 });
  recordTrials(ws, [{ source: String(b.source), symbol: sym.id, timeframe: svc.canonicalTf(String(b.timeframe)), inputs: b.inputs, properties: b.properties }]);
  return { family: familyOf(String(b.source)), count: countTrials(ws, String(b.source)) };
});
app.post('/api/v1/carry', { config: { rateLimit: { max: 6, timeWindow: '1 minute', keyGenerator: clientIp } } }, async (req: any) => backtestCarry(req.body ?? {}));
app.post('/api/v1/backtest/matrix', { config: { rateLimit: { max: 6, timeWindow: '1 minute', keyGenerator: clientIp } } }, async (req: any) => svc.backtestMatrix(req.body ?? {}, optWs(req)));
app.post('/api/v1/indicator', heavy, async (req: any) => svc.indicator(req.body ?? {}));
app.post('/api/v1/optimize', { config: { rateLimit: { max: 6, timeWindow: '1 minute', keyGenerator: clientIp } } }, async (req: any) => svc.runOptimize(req.body ?? {}, optWs(req)));
app.post('/api/v1/validate', async (req: any) => svc.validate(String(req.body?.source ?? '')));
app.get('/api/v1/examples', async () => svc.examples());
app.get('/api/v1/examples/:id', async (req: any, reply) => svc.example(req.params.id) ?? reply.code(404).send({ error: 'Not found' }));
app.get('/api/v1/openapi.json', async () => openapi(config.publicUrl));


// ---------------------------------------------------------------- demo accounts
const wsKey = (req: any) => acct.authWorkspace((req.headers['x-workspace-key'] as string) || (req.headers.authorization as string));
app.post('/api/v1/workspaces', { config: { rateLimit: { max: 10, timeWindow: '1 hour', keyGenerator: clientIp } } }, async () => acct.createWorkspace());
app.get('/api/v1/accounts', async (req: any) => acct.listAccounts(wsKey(req)));
app.post('/api/v1/accounts', async (req: any) => acct.createAccount(wsKey(req), req.body ?? {}));
app.get('/api/v1/accounts/:id', async (req: any) => acct.getAccount(wsKey(req), req.params.id));
app.patch('/api/v1/accounts/:id', async (req: any) => acct.updateAccount(wsKey(req), req.params.id, req.body ?? {}));
app.delete('/api/v1/accounts/:id', async (req: any) => acct.archiveAccount(wsKey(req), req.params.id));
app.post('/api/v1/accounts/:id/reset', async (req: any) => acct.resetAccount(wsKey(req), req.params.id));
app.get('/api/v1/accounts/:id/history', async (req: any) => acct.history(wsKey(req), req.params.id, Number(req.query.limit) || 500));
app.get('/api/v1/accounts/:id/report', async (req: any) => acct.strategyReport(wsKey(req), req.params.id));
app.post('/api/v1/accounts/:id/orders', { config: { rateLimit: { max: 120, timeWindow: '1 minute', keyGenerator: clientIp } } }, async (req: any) => acct.order(wsKey(req), req.params.id, req.body ?? {}));
app.delete('/api/v1/accounts/:id/orders/:oid', async (req: any) => acct.cancel(wsKey(req), req.params.id, req.params.oid));
app.post('/api/v1/accounts/:id/close', async (req: any) => acct.close(wsKey(req), req.params.id, String(req.body?.symbol ?? ''), req.body?.pct));

app.get('/llms.txt', async (_req, reply) => reply.type('text/markdown; charset=utf-8').send(PINE_GUIDE));

// ---------------------------------------------------------------- MCP (stateless Streamable HTTP)
app.post('/mcp', heavy, async (req: any, reply) => {
  const server = createMcpServer((req.headers['x-workspace-key'] as string) || (req.headers.authorization as string) || undefined);
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  reply.hijack();
  reply.raw.on('close', () => { transport.close(); server.close(); });
  await server.connect(transport);
  await transport.handleRequest(req.raw, reply.raw, req.body);
});
const notAllowed = async (_req: any, reply: any) => reply.code(405).header('allow', 'POST').send({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed: use POST (stateless server)' }, id: null });
app.get('/mcp', notAllowed);
app.delete('/mcp', notAllowed);

// ---------------------------------------------------------------- web app
if (existsSync(config.webDist)) {
  await app.register(fstatic, {
    root: config.webDist,
    wildcard: false,
    setHeaders(reply: any, path: string) {
      reply.header('cache-control', /[\\/]assets[\\/]/.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache');
    },
  });
  // '/' is the static landing page (index.html, served by fstatic). The Svelte app lives at /app.
  const appHtml = join(config.webDist, 'app.html');
  const notFoundHtml = join(config.webDist, '404.html');
  const sendApp = async (_req: any, reply: any) => reply.type('text/html').header('cache-control', 'no-cache').send(readFileSync(appHtml));
  app.get('/app', sendApp);
  app.get('/app/*', sendApp);
  app.setNotFoundHandler((req, reply) => {
    // real 404s (not the SPA shell) so crawlers never see soft-404 duplicates of the home page
    if (req.method === 'GET' && !req.url.startsWith('/api/') && existsSync(notFoundHtml)) return reply.code(404).type('text/html').header('cache-control', 'no-cache').send(readFileSync(notFoundHtml));
    reply.code(404).send({ error: 'Not found' });
  });
}

// ---------------------------------------------------------------- boot
loadFromDb();
startPool();
refreshUniverse().catch((e) => log('universe refresh failed', String(e)));
refreshDelisted().catch((e) => log('delisted refresh failed', String(e)));
setInterval(() => refreshUniverse().catch((e) => log('universe refresh failed', String(e))), 3600_000).unref();
// demo accounts: order matching (5 s), funding/liquidation (60 s), equity snapshots (5 min),
// strategy forward tests (30 s) and the daily verified backup of the accounts database.
let tick = 0;
setInterval(async () => {
  tick++;
  try { await matchOnce(); } catch (e) { log('match failed', String(e)); }
  if (tick % 12 === 0) { try { await maintain(tick % 60 === 0); } catch (e) { log('maintain failed', String(e)); } }
}, 5_000).unref();
setInterval(() => { forwardTick().catch((e) => log('forward failed', String(e))); }, 30_000).unref();
const backupIfDue = () => { const age = lastBackupAge(); if (config.backupDir && (age == null || age > 23.5 * 3600_000)) backupAccounts(); };
setTimeout(backupIfDue, 60_000).unref();
setInterval(backupIfDue, 3600_000).unref();
setInterval(() => { try { evictIfNeeded(); } catch (e) { log('evict failed', String(e)); } }, 600_000).unref();

await app.listen({ port: config.port, host: config.host });
log(`hindsight listening on ${config.host}:${config.port}`);

for (const sig of ['SIGTERM', 'SIGINT'] as const) process.on(sig, async () => { await app.close(); process.exit(0); });
