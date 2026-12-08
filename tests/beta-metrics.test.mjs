import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createBetaMetrics } from '../beta-metrics.mjs';
import { openHistoryDatabase } from '../local-storage.mjs';
import { declarationFromHash, declarationPath, declarationUrl } from '../declaration.mjs';

const origin = 'http://127.0.0.1:4178';
const makeRequest = (path, body, requestOrigin = origin) => new Request(origin + path, body && {
  method: 'POST', headers: { Origin: requestOrigin, 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

test('counts distinct browsers per action and returns on a different day only', async t => {
  const temp = mkdtempSync(join(tmpdir(), 'vigie-beta-'));
  const db = openHistoryDatabase(temp);
  t.after(() => { db.close(); rmSync(temp, { recursive: true, force: true }); });
  const first = randomUUID();
  const second = randomUUID();
  let time = Date.parse('2026-12-08T10:00:00Z');
  const metrics = createBetaMetrics(db, { enabled: true, now: () => time });
  const record = (browser, kind, from) => metrics(makeRequest('/api/beta-events', { browser, kind }, from));
  for (const [browser, kind] of [[first, 'visit'], [first, 'visit'], [second, 'visit'], [first, 'follow'],
    [first, 'follow'], [second, 'share'], [first, 'alert-email'], [second, 'alert-site']]) {
    assert.equal((await record(browser, kind)).status, 204);
  }
  assert.equal((await record(first, 'other')).status, 400);
  assert.equal((await record(second, 'follow', 'https://other.invalid')).status, 403);
  let snapshot = await (await metrics(makeRequest('/api/beta-metrics'))).json();
  assert.deepEqual(snapshot.counts, { visit: 2, follow: 1, 'alert-site': 1, 'alert-email': 1, share: 1, returned: 0 });
  time += 86_400_000;
  await record(first, 'visit');
  snapshot = await (await metrics(makeRequest('/api/beta-metrics'))).json();
  assert.equal(snapshot.counts.visit, 2);
  assert.equal(snapshot.counts.returned, 1);
  time += 31 * 86_400_000;
  snapshot = await (await metrics(makeRequest('/api/beta-metrics'))).json();
  assert.ok(Object.values(snapshot.counts).every(value => value === 0));

  const disabled = createBetaMetrics(db, { enabled: false });
  assert.equal((await disabled(makeRequest('/api/beta-events', { browser: first, kind: 'visit' }))).status, 404);
  assert.deepEqual(await (await disabled(makeRequest('/api/beta-metrics'))).json(), { enabled: false });
});

test('alert origin survives opening the operation but is dropped from shared links', () => {
  const id = '2026DD1137000:1';
  const email = new URL(declarationUrl(origin, 'FR', id, 'email'));
  assert.deepEqual(declarationFromHash(email.hash), { market: 'FR', accession: '2026DD1137000', id, origin: 'email' });
  assert.equal(declarationFromHash(declarationPath('FR', id, 'site')).origin, 'site');
  assert.equal(declarationUrl(email, 'FR', id), origin + '/#declaration/FR/2026DD1137000%3A1');
});
