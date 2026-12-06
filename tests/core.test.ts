import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTf, tfKey, bucketStart, canAggregate } from '../shared/timeframes.ts';
import { buildReport } from '../shared/report.ts';
import type { Bar, Trade } from '../shared/types.ts';

test('timeframes parse and canonicalise', () => {
  assert.equal(tfKey('1h'), '60');
  assert.equal(tfKey('4h'), '240');
  assert.equal(tfKey('1d'), '1D');
  assert.equal(tfKey('D'), '1D');
  assert.equal(tfKey('W'), '1W');
  assert.equal(tfKey('M'), '1M');
  assert.equal(tfKey('1440'), '1D');
  assert.throws(() => parseTf('abc'));
});

test('weekly buckets start on Monday and months on the 1st (UTC)', () => {
  const wed = Date.UTC(2024, 0, 3, 15); // Wed 2024-01-03
  assert.equal(new Date(bucketStart(wed, parseTf('W'))).toISOString(), '2024-01-01T00:00:00.000Z');
  assert.equal(new Date(bucketStart(wed, parseTf('M'))).toISOString(), '2024-01-01T00:00:00.000Z');
  assert.equal(new Date(bucketStart(Date.UTC(2024, 4, 20), parseTf('3M'))).toISOString(), '2024-04-01T00:00:00.000Z');
});

test('aggregation compatibility', () => {
  assert.ok(canAggregate(parseTf('15'), parseTf('45')));
  assert.ok(canAggregate(parseTf('60'), parseTf('240')));
  assert.ok(canAggregate(parseTf('1D'), parseTf('1W')));
  assert.ok(canAggregate(parseTf('1D'), parseTf('1M')));
  assert.ok(!canAggregate(parseTf('60'), parseTf('90')));
});

test('report: one winning long trade', () => {
  const day = 86_400_000;
  const bars: Bar[] = [100, 110, 120, 130].map((c, i) => ({ t: i * day, o: c, h: c, l: c, c, v: 1 }));
  const trades: Trade[] = [{ id: '1', side: 'long', qty: 10, entryId: 'L', entryTime: day, entryPrice: 110, exitId: 'X', exitTime: 3 * day, exitPrice: 130, open: false, pnl: 200, commission: 0, mae: 0, mfe: 200 }];
  const r = buildReport(bars, trades, 1000);
  assert.equal(r.all.netProfit, 200);
  assert.equal(r.all.totalTrades, 1);
  assert.equal(r.all.winRate, 100);
  assert.equal(r.finalEquity, 1200);
  assert.equal(r.maxDrawdown, 0);
  assert.ok(Math.abs(r.buyHoldReturnPct - (130 / 110 - 1) * 100) < 1e-9);
});
