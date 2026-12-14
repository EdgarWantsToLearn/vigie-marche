import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderCompanyMarket } from '../company-market-panel.js';

class Element {
  constructor(tag = 'div') {
    this.tag = tag;
    this.children = [];
    this.attributes = {};
  }
  set textContent(value) { this.children = [value]; }
  get textContent() { return this.children.map(child => child instanceof Element ? child.textContent : child).join(''); }
  setAttribute(name, value) { this.attributes[name] = value; }
  append(...children) { this.children.push(...children); }
  replaceChildren(...children) { this.children = children; }
}

test('company market keeps PEA independent, ignores obsolete responses and deduplicates identity', async t => {
  const targets = new Map(['company-market-status', 'company-market-content', 'company-pea-status']
    .map(id => [id, new Element()]));
  globalThis.document = {
    getElementById: id => targets.get(id),
    createElement: tag => new Element(tag),
    createElementNS: (_, tag) => new Element(tag),
  };
  globalThis.location = { protocol: 'https:' };
  t.after(() => { delete globalThis.document; delete globalThis.location; });

  const requests = [];
  t.mock.method(globalThis, 'fetch', (path, { signal }) => new Promise(resolve => requests.push({ path, signal, resolve })));
  const status = targets.get('company-market-status');
  const content = targets.get('company-market-content');
  const pea = targets.get('company-pea-status');
  const first = { isin: 'FR0000130809', yahooSymbol: 'GLE.PA', currency: 'EUR' };
  const second = { isin: 'FR0000052292', yahooSymbol: 'RMS.PA', currency: 'EUR' };
  const response = (identity, close) => Response.json({
    source: 'yahoo_finance', symbol: identity.yahooSymbol, currency: 'EUR', price_basis: 'adjusted',
    as_of: '2026-12-05T00:00:00+01:00', fetched_at: '2026-12-05T18:24:00Z',
    bars: [
      { timestamp: '2026-12-04T00:00:00+01:00', close: close - 1 },
      { timestamp: '2026-12-05T00:00:00+01:00', close },
    ],
  });
  const firstLoad = renderCompanyMarket(first);
  assert.equal(content.attributes['data-quote-supported'], 'true');
  const duplicate = renderCompanyMarket({ ...first });
  assert.equal(requests.length, 2);
  assert.equal(requests[0].path, '/api/company-market?isin=' + first.isin);
  const secondLoad = renderCompanyMarket(second);
  assert.equal(requests[0].signal.aborted, true);
  requests[2].resolve(response(second, 241));
  requests[3].resolve(new Response(null, { status: 503 }));
  await secondLoad;
  assert.match(content.textContent, /RMS\.PA.*Séance du 5 déc\. 2026.*Source Yahoo Finance/);
  assert.match(content.textContent, /Plus bas.*240.*Plus haut.*241/);
  assert.match(pea.textContent, /indisponible/);

  requests[0].resolve(response(first, 22));
  requests[1].resolve(Response.json({ instruments: {} }));
  await Promise.all([firstLoad, duplicate]);
  assert.match(content.textContent, /RMS\.PA/);

  await renderCompanyMarket(null);
  assert.equal(content.attributes['data-quote-supported'], 'false');
  assert.equal(content.textContent, '');
  const thirdLoad = renderCompanyMarket(first);
  requests[4].resolve(new Response(null, { status: 404 }));
  requests[5].resolve(Response.json({ instruments: { [first.isin]: {
    status: 'eligible', provider: 'Euronext', checkedOn: '2026-12-05', source: 'https://live.euronext.com/',
  } } }));
  await thirdLoad;
  assert.match(status.textContent, /Aucun cours disponible/);
  assert.match(pea.textContent, /Éligible au PEA.*5 déc\. 2026.*Source Euronext/);
});

test('PEA evidence can be loaded for a declared ISIN without a verified quote', async t => {
  const targets = new Map(['company-market-status', 'company-market-content', 'company-pea-status']
    .map(id => [id, new Element()]));
  globalThis.document = {
    getElementById: id => targets.get(id),
    createElement: tag => new Element(tag),
  };
  globalThis.location = { protocol: 'https:' };
  t.after(() => { delete globalThis.document; delete globalThis.location; });

  const isin = 'FR0000121204';
  const calls = [];
  t.mock.method(globalThis, 'fetch', async path => {
    calls.push(path);
    return Response.json({ instruments: { [isin]: {
      status: 'eligible', provider: 'Euronext', checkedOn: '2026-12-08',
      source: 'https://live.euronext.com/', expiresAt: Date.now() + 60_000,
    } } });
  });

  await renderCompanyMarket(null, isin);
  assert.deepEqual(calls, ['/api/pea?isin=' + isin]);
  const pea = targets.get('company-pea-status');
  assert.match(pea.textContent, /Éligible au PEA.*8 déc\. 2026.*Source Euronext/);
  assert.equal(pea.children.find(child => child instanceof Element).href, 'https://live.euronext.com/');
});
