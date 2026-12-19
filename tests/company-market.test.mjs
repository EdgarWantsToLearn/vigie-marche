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
  assert.deepEqual(companyFromHash(companyPath(row.market, row.issuer, row.isin, 'cotation')),
    { ...row, section: 'cotation' });
  assert.equal(companyFromHash(companyPath(row.market, row.issuer, row.isin) + '/unknown'), null);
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

test('hosted quote bridge forwards only a verified symbol with private authorization', async () => {
  const result = await companyMarketResponse(request('isin=FR0000130809'), 'https://market.example', async (url, options) => {
    assert.equal(url.href, 'https://market.example/v1/history?symbol=GLE.PA&period=6mo&interval=1d');
    assert.equal(options.headers.Authorization, 'Bearer secret');
    assert.equal(options.redirect, 'manual');
    return Response.json(valid);
  }, 'secret');
  assert.equal(result.status, 200);
  assert.equal((await result.json()).symbol, 'GLE.PA');
  const absent = await companyMarketResponse(request('isin=FR0000130809'), 'https://market.example',
    () => assert.fail('must not fetch without token'));
  assert.equal(absent.status, 503);
});

test('unknown instruments do not query the market provider', async () => {
  const noFetch = () => assert.fail('Unexpected provider request');
  assert.equal((await companyMarketResponse(request('isin=US0378331005'), 8765, noFetch)).status, 404);
  assert.equal((await companyMarketResponse(request('isin=FR0000130809&symbol=DSY.PA'), 8765, noFetch)).status, 400);
});

test('hosted quote uses the public series when private market configuration is absent', async () => {
  const result = await companyMarketResponse(request('isin=FR0000130809'), undefined, async url => {
    assert.equal(url.hostname, 'query1.finance.yahoo.com');
    assert.equal(url.pathname, '/v8/finance/chart/GLE.PA');
    return Response.json({ chart: { result: [{ meta: { symbol: 'GLE.PA', currency: 'EUR' },
      timestamp: [1796342400], indicators: { quote: [{ close: [67] }], adjclose: [{ adjclose: [66.5] }] } }] } });
  });
  assert.equal(result.status, 200);
  assert.equal((await result.json()).bars[0].close, 66.5);
});

test('MACOMPTA.FR filing resolves to its ISIN-matched Paris share and quote', async () => {
  const filing = { market: 'FR', issuer: 'MACOMPTA.FR', isin: 'FR001400NQB6', isShare: true };
  const identity = companyInstrument([filing], { market: 'FR', issuer: filing.issuer, isin: filing.isin });
  assert.equal(identity.yahooSymbol, 'ALCPA.PA');
  const result = await companyMarketResponse(request('isin=' + filing.isin), 8765, async url => {
    assert.equal(url.searchParams.get('symbol'), 'ALCPA.PA');
    return Response.json({ symbol: 'ALCPA.PA', currency: 'EUR', source: 'yahoo_finance',
      as_of: '2026-12-18T16:00:00Z', fetched_at: '2026-12-19T10:00:00Z',
      bars: [{ timestamp: '2026-12-18T16:00:00Z', close: 5 }] });
  });
  assert.equal(result.status, 200);
  assert.equal((await result.json()).symbol, 'ALCPA.PA');
});
