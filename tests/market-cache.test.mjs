import test from 'node:test';
import assert from 'node:assert/strict';
import { marketResponseWithCache } from '../market-cache.mjs';

const series = { symbol: 'GLE.PA', source: 'yahoo_finance', fetched_at: '2026-12-19T10:00:00Z',
  bars: [{ timestamp: '2026-12-18T16:00:00Z', close: 67 }] };

function database() {
  const entries = new Map();
  return { entries, prepare(sql) { return { bind(...args) { return {
    first: async () => entries.get(args[0]) ?? null,
    run: async () => { if (sql.startsWith('INSERT')) entries.set(args[0], { payload: args[1], fetched_at: args[2] }); },
  }; } }; } };
}

test('market series is reused while fresh and retained during an outage', async () => {
  const db = database();
  let calls = 0;
  const current = () => { calls++; return Response.json(series); };
  assert.equal((await marketResponseWithCache(db, 'quote:GLE.PA', 'GLE.PA', current, 1000000)).status, 200);
  const recent = await marketResponseWithCache(db, 'quote:GLE.PA', 'GLE.PA', () => { throw Error('should use cache'); }, 1000001);
  assert.equal((await recent.json()).cache_status, 'recent');
  assert.equal(calls, 1);
  const saved = await marketResponseWithCache(db, 'quote:GLE.PA', 'GLE.PA', () => new Response(null, { status: 503 }), 1000000 + 7 * 60 * 60 * 1000);
  assert.equal((await saved.json()).cache_status, 'saved');
  const expired = await marketResponseWithCache(db, 'quote:GLE.PA', 'GLE.PA', () => new Response(null, { status: 503 }), 1000000 + 15 * 24 * 60 * 60 * 1000);
  assert.equal(expired.status, 503);
});

test('wrong symbol is never served or saved as a verified series', async () => {
  const db = database();
  await marketResponseWithCache(db, 'quote:GLE.PA', 'GLE.PA', () => Response.json({ ...series, symbol: 'OTHER' }), 1000);
  assert.equal(db.entries.size, 0);
  const failed = await marketResponseWithCache(db, 'quote:GLE.PA', 'GLE.PA', () => new Response(null, { status: 503 }), 1001);
  assert.equal(failed.status, 503);
});

test('a saved series returns immediately while refresh runs in the background', async () => {
  const db = database();
  db.entries.set('quote:GLE.PA', { payload: JSON.stringify(series), fetched_at: 1000 });
  let release;
  const pending = new Promise(resolve => { release = resolve; });
  let background;
  const ctx = { waitUntil(task) { background = task; } };
  const result = await marketResponseWithCache(db, 'quote:GLE.PA', 'GLE.PA', () => pending, 1000 + 7 * 60 * 60 * 1000, ctx);
  assert.equal((await result.json()).cache_status, 'saved');
  assert.ok(background);
  release(Response.json(series));
  await background;
  assert.ok(db.entries.get('quote:GLE.PA').fetched_at > 1000);
});
