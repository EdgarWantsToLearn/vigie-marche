import test from 'node:test';
import assert from 'node:assert/strict';
import { hostedTools } from '../hosted-tools.mjs';

test('hosted tools forward only supported read-only routes with private authorization', async () => {
  const env = { MARKET_API_URL: 'https://market.example', MARKET_API_TOKEN: 'secret' };
  const response = await hostedTools(new Request('https://vigie.example/api/tools/options?spot=100'), env, async (url, init) => {
    assert.equal(url.href, 'https://market.example/v1/options?spot=100');
    assert.equal(init.headers.Authorization, 'Bearer secret');
    assert.equal(init.redirect, 'manual');
    return Response.json({ price: 4 });
  });
  assert.equal((await response.json()).price, 4);
  assert.equal(await hostedTools(new Request('https://vigie.example/api/tools/unknown'), env), null);
});

test('hosted tools preserve upstream errors and download headers', async () => {
  const env = { MARKET_API_URL: 'https://market.example', MARKET_API_TOKEN: 'secret' };
  const csv = await hostedTools(new Request('https://vigie.example/api/tools/report?format=csv'), env, async () =>
    new Response('section,key,value\n', { headers: { 'Content-Type': 'text/csv', 'Content-Disposition': 'attachment; filename="backtest.csv"' } }));
  assert.equal(csv.status, 200);
  assert.equal(csv.headers.get('Content-Disposition'), 'attachment; filename="backtest.csv"');
  assert.equal(await csv.text(), 'section,key,value\n');
  const error = await hostedTools(new Request('https://vigie.example/api/tools/history?symbol=BAD'), env, async () =>
    Response.json({ error: { code: 'no_data' } }, { status: 404 }));
  assert.equal(error.status, 404);
  assert.equal((await error.json()).error.code, 'no_data');
});

test('hosted tools fail closed on missing configuration, redirects and invalid requests', async () => {
  const request = new Request('https://vigie.example/api/tools/options?spot=100');
  const missing = await hostedTools(request, {}, () => assert.fail('must not fetch without configuration'));
  assert.equal(missing.status, 503);
  assert.equal((await missing.json()).error.code, 'market_api_unconfigured');
  const env = { MARKET_API_URL: 'https://market.example', MARKET_API_TOKEN: 'secret' };
  const redirect = await hostedTools(request, env, async () => new Response(null, { status: 302, headers: { Location: 'https://other.example' } }));
  assert.equal(redirect.status, 502);
  assert.equal((await redirect.json()).error.code, 'market_api_redirect');
  const mutation = await hostedTools(new Request(request.url, { method: 'POST' }), env, () => assert.fail('must not forward POST'));
  assert.equal(mutation.status, 400);
  const oversized = await hostedTools(new Request('https://vigie.example/api/tools/history?q=' + 'x'.repeat(1001)), env,
    () => assert.fail('must not forward oversized query'));
  assert.equal(oversized.status, 400);
});

test('hosted impact benchmark can use a public series without private configuration', async () => {
  const request = new Request('https://vigie.example/api/tools/history?symbol=SPY&period=6mo&interval=1d');
  const result = await hostedTools(request, {}, async url => {
    assert.equal(url.pathname, '/v8/finance/chart/SPY');
    return Response.json({ chart: { result: [{ meta: { symbol: 'SPY', currency: 'USD' },
      timestamp: [1796342400], indicators: { quote: [{ close: [600] }] } }] } });
  });
  assert.equal(result.status, 200);
  assert.equal((await result.json()).bars[0].close, 600);
  const rejected = await hostedTools(new Request('https://vigie.example/api/tools/history?symbol=BAD&period=6mo&interval=1d'), {},
    () => assert.fail('unknown symbol must not reach public source'));
  assert.equal(rejected.status, 503);
});
