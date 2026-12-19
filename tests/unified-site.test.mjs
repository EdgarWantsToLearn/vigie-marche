import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readdirSync, rmdirSync, unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { financeResponse } from '../unified-gateway.mjs';
import { openHistoryDatabase } from '../local-storage.mjs';

const request = (path, init) => new Request('http://127.0.0.1:4178' + path, init);

test('the site exposes a verified catalogue and forwards only supported analysis routes', async () => {
  const catalog = await (await financeResponse(request('/api/tools/catalog'), 8765)).json();
  assert.equal(catalog.instruments.length, 100);
  assert.equal(catalog.instruments.find(item => item.isin === 'FR001400NQB6')?.yahooSymbol, 'ALCPA.PA');
  const never = () => assert.fail('Unexpected upstream call');
  assert.equal(await financeResponse(request('/api/tools/other'), 8765, never), null);
  assert.equal((await financeResponse(request('/api/tools/report', { method: 'POST' }), 8765, never)).status, 405);
  const report = await financeResponse(request('/api/tools/report?format=csv'), 8765, url => {
    assert.equal(url.href, 'http://127.0.0.1:8765/v1/report?format=csv');
    return new Response('date,capital', { headers: { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename=test.csv' } });
  });
  assert.equal(report.headers.get('Content-Disposition'), 'attachment; filename=test.csv');
});

test('portfolio valuation accepts local bounded JSON and rejects cross-origin writes', async () => {
  const body = JSON.stringify({ positions: [] });
  const local = request('/api/portfolio/valuation', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://127.0.0.1:4178' }, body,
  });
  const result = await financeResponse(local, 8765, async (url, init) => {
    assert.equal(url.pathname, '/v1/portfolio/valuation');
    assert.equal(await init.body.text(), body);
    return Response.json({ positions: [] });
  });
  assert.equal(result.status, 200);
  const foreign = request('/api/portfolio/valuation', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://other.invalid' }, body,
  });
  assert.equal((await financeResponse(foreign, 8765, () => assert.fail('cross-origin request forwarded'))).status, 403);
});

test('the local archive preserves disclosures between server restarts', () => {
  const folder = mkdtempSync(join(tmpdir(), 'vigie-unifie-'));
  try {
    const first = openHistoryDatabase(folder);
    try {
      first.batch([first.prepare('INSERT INTO vigie_disclosures VALUES (?, ?, ?, ?, ?)').bind(
        'FR', 'test', '2026-12-01', 1, '[]',
      )]);
    } finally { first.close(); }
    const second = openHistoryDatabase(folder);
    try {
      assert.equal(second.prepare('SELECT accession FROM vigie_disclosures').bind().first().accession, 'test');
    } finally { second.close(); }
  } finally {
    for (const name of readdirSync(folder)) unlinkSync(join(folder, name));
    rmdirSync(folder);
  }
});
