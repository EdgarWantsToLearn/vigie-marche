import assert from 'node:assert/strict';
import test from 'node:test';
import { companyPath, companyFromHash } from '../panels.js';
import { companyMarketResponse } from '../quote-bridge.mjs';
import { companyInstrument } from '../instrument-identity.mjs';

const row = { market: 'FR', issuer: 'Société Générale', isin: 'FR0000130809' };

test('links the idea to its exact declared title and preserves old deep links', () => {
  const parsed = companyFromHash(companyPath(row.market, row.issuer, row.isin));
  assert.deepEqual(parsed, row);
  assert.deepEqual(companyFromHash(companyPath('FR', row.issuer)), { market: 'FR', issuer: row.issuer });
  assert.equal(companyInstrument([row], parsed).yahooSymbol, 'GLE.PA');
  assert.equal(companyInstrument([row], { ...parsed, isin: 'FR0014003TT8' }), null);
  assert.equal(companyInstrument([row, { ...row, isin: 'FR0014003TT8' }], { market: 'FR', issuer: row.issuer }), null);
});

const end = '2026-12-04T00:00:00+01:00';
const valid = { symbol: 'GLE.PA', currency: 'EUR', source: 'yahoo_finance', as_of: end, fetched_at: '2026-12-05T20:00:00Z',
  price_basis: 'adjusted', bars: [{ timestamp: end, close: 67 }] };
const request = query => new Request('http://127.0.0.1/api/company-market?' + query);

test('the bridge asks the loopback API for the verified symbol and checks quote identity', async () => {
  const result = await companyMarketResponse(request('isin=FR0000130809'), 8765, async url => {
    assert.equal(url.toString(), 'http://127.0.0.1:8765/v1/history?symbol=GLE.PA&period=6mo&interval=1d');
    return Response.json(valid);
  });
  assert.equal(result.status, 200);
  assert.equal((await result.json()).symbol, 'GLE.PA');
  const wrong = await companyMarketResponse(request('isin=FR0000130809'), 8765,
    async () => Response.json({ ...valid, symbol: 'DSY.PA' }));
  assert.equal(wrong.status, 502);
});

test('unknown instruments do not query the market provider', async () => {
  const noFetch = () => assert.fail('Unexpected provider request');
  assert.equal((await companyMarketResponse(request('isin=FR0000035305'), 8765, noFetch)).status, 404);
  assert.equal((await companyMarketResponse(request('isin=FR0000130809&symbol=DSY.PA'), 8765, noFetch)).status, 400);
});
