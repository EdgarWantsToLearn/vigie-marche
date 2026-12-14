import test from 'node:test';
import assert from 'node:assert/strict';
import { instrumentCatalog } from '../instrument-identity.mjs';
import { searchVerifiedInstruments, hasRecentFiling, catalogCompanyPath } from '../company-search.mjs';
import { companyFromHash } from '../panels.js';
import { catalogCompanyInstrument } from '../instrument-identity.mjs';

const catalog = instrumentCatalog();

test('company search finds the same verified title by name, ticker and ISIN', () => {
  for (const query of ['Dassault', 'DSY', 'FR0014003TT8']) {
    assert.equal(searchVerifiedInstruments(query, catalog)[0].isin, 'FR0014003TT8');
  }
  assert.equal(searchVerifiedInstruments('aapl', catalog)[0].ticker, 'AAPL');
  assert.deepEqual(searchVerifiedInstruments('zzzzzzxyz', catalog), []);
});

test('catalogue links open the exact verified stock on the quote section', () => {
  const dassault = searchVerifiedInstruments('DSY', catalog)[0];
  const apple = searchVerifiedInstruments('AAPL', catalog)[0];
  assert.deepEqual(companyFromHash(catalogCompanyPath(dassault)),
    { market: 'FR', issuer: 'Dassault Systèmes', isin: 'FR0014003TT8', section: 'cotation' });
  assert.deepEqual(companyFromHash(catalogCompanyPath(apple)),
    { market: 'US', issuer: 'Apple', ticker: 'AAPL', section: 'cotation' });
  assert.equal(catalogCompanyInstrument(companyFromHash(catalogCompanyPath(dassault))).yahooSymbol, 'DSY.PA');
  assert.equal(catalogCompanyInstrument(companyFromHash(catalogCompanyPath(apple))).yahooSymbol, 'AAPL');
  assert.equal(catalogCompanyInstrument({ market: 'FR', issuer: 'Autre société', isin: dassault.isin }), null);
});

test('recent filing presence uses the exact verified instrument identifier and publication date', () => {
  const dassault = searchVerifiedInstruments('DSY', catalog)[0];
  const now = Date.parse('2026-12-14T12:00:00Z');
  assert.equal(hasRecentFiling(dassault, [{ isin: 'FR0014003TT8', published: '2026-12-11' }], now), true);
  assert.equal(hasRecentFiling(dassault, [{ isin: 'FR0014003TT8', published: '2026-10-11' }], now), false);
  assert.equal(hasRecentFiling(dassault, [{ isin: 'FR0000130809', published: '2026-12-11' }], now), false);
  const apple = searchVerifiedInstruments('AAPL', catalog)[0];
  assert.equal(hasRecentFiling(apple, [{ ticker: 'AAPL', issuerCik: '0000320193', published: '2026-12-11' }], now), true);
  assert.equal(hasRecentFiling(apple, [{ ticker: 'AAPL', issuerCik: '1', published: '2026-12-11' }], now), false);
});
