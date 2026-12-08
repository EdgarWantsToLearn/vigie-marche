import assert from 'node:assert/strict';
import test from 'node:test';
import { findEligibleCandidates, marketIdeas } from './ideas.mjs';
import { peaResults, readPeaFlag } from './pea.mjs';
import { recentPeaReference, sp500Pea } from './pea-reference.mjs';

const societegenerale = 'FR0000130809';
const sanofi = 'FR0000120578';
const executionDay = '2026-12-01';
const now = Date.parse('2026-12-05');
const buy = (issuer, isin, owner) => ({
  issuer, isin, owner, market: 'FR', code: 'P', leadership: true, isShare: true,
  date: executionDay, shares: 10, price: 10, currency: 'EUR', published: '2026-12-03T08:00:00Z',
});

test('a sale with an unresolved ISIN is disclosed and weakens the ranking', () => {
  const sg = buy('SOCIÉTÉ GÉNÉRALE', societegenerale, 'A');
  const report = marketIdeas([sg, { ...sg, owner: 'B' }, buy('SANOFI', sanofi, 'C'),
    { ...sg, code: 'S', isin: null }], 30, now);
  assert.equal(report.sales, 1);
  assert.deepEqual(report.candidates.map(item => [item.isin, item.level, item.unidentifiedSales.length]),
    [[sanofi, 'watch', 0], [societegenerale, 'uncertain', 1]]);
});

test('eligibility scan continues after the first twelve candidates and honors rank', async () => {
  const candidates = Array.from({ length: 19 }, (_, index) => ({ isin: `test-${index}` }));
  const lookup = async ids => Object.fromEntries(ids.map(isin => [isin, {
    status: Number(isin.slice(5)) >= 13 ? 'eligible' : 'unknown',
  }]));
  const result = await findEligibleCandidates(candidates, lookup);
  assert.deepEqual(result.matches.map(({ item }) => item.isin), candidates.slice(13, 18).map(item => item.isin));
  assert.equal(result.interrupted, false);
});

test('when a market response fails the following Euronext venues are checked', async () => {
  const fetcher = async url => url.includes('-ALXP/')
    ? new Response('<p class="flag">Éligibilité&nbsp;PEA <strong><em>Eligible to PEA</em></strong></p>')
    : new Response('', { status: 404 });
  const result = (await peaResults([sanofi], fetcher))[sanofi];
  assert.equal(result.status, 'eligible');
  assert.equal(result.verification, 'live');
  assert.match(result.source, /-ALXP\//);
  assert.deepEqual(result.attempts.map(({ outcome }) => outcome), ['http-404', 'eligible']);
});

test('an issuer product page needs both the exact ISIN and an explicit PEA field', async () => {
  const row = '<tr><th>Eligibilité au PEA</th><td>Oui</td></tr>';
  const fetcher = async url => new Response(url.includes('amundietf')
    ? '<table><tr><th>Code ISIN</th><td>' + sp500Pea + '</td></tr>' + row + '</table>' : '');
  const result = (await peaResults([sp500Pea], fetcher))[sp500Pea];
  assert.equal(result.status, 'eligible');
  assert.equal(result.provider, 'Amundi');
  assert.equal(result.verification, 'live');
  const other = async url => new Response(url.includes('amundietf') ? '<table>' + row + '</table>' : '');
  assert.notEqual((await peaResults([sp500Pea], other))[sp500Pea].verification, 'live');
});

test('the official flag recognises a negative status and ignores PEA-PME', () => {
  assert.equal(readPeaFlag('<p>Eligibility PEA <strong>Not eligible to PEA</strong></p>'), 'ineligible');
  assert.equal(readPeaFlag('<p>Éligibilité PEA-PME <strong>Oui</strong></p>'), 'unknown');
});

test('bundled issuer evidence is identified as dated and expires', () => {
  const evidence = recentPeaReference(societegenerale, now);
  assert.equal(evidence.verification, 'reference');
  assert.equal(evidence.provider, 'Société Générale');
  assert.equal(recentPeaReference(societegenerale, Date.parse('2026-12-12')), null);
});

test('the edge cache refreshes old evidence and preserves its last verified date during an outage', async t => {
  const options = { origin: 'https://vigie.example' };
  let saved;
  let available = true;
  const cache = {
    match: async () => saved && Response.json(saved),
    put: async (key, response) => {
      assert.equal(new URL(key.url).origin, options.origin);
      saved = await response.json();
    },
  };
  Object.defineProperty(globalThis, 'caches', { configurable: true, value: { default: cache } });
  t.after(() => { delete globalThis.caches; });
  const fetcher = async () => new Response('<p>Éligibilité PEA <strong>Eligible to PEA</strong></p>', { status: available ? 200 : 503 });
  assert.equal((await peaResults([sanofi], fetcher, options))[sanofi].verification, 'live');
  available = false;
  assert.equal((await peaResults([sanofi], fetcher, options))[sanofi].verification, 'cache');
  saved.verifiedAt -= 7 * 60 * 60_000;
  saved.checkedOn = new Date(saved.verifiedAt).toISOString().slice(0, 10);
  const stale = (await peaResults([sanofi], fetcher, options))[sanofi];
  assert.equal(stale.verification, 'last-verified');
  assert.equal(stale.checkedOn, saved.checkedOn);
  assert.equal(stale.attempts[0].outcome, 'http-503');
  saved.expiresAt = Date.now() - 1;
  assert.equal((await peaResults([sanofi], fetcher, options))[sanofi].status, 'unknown');

  available = true;
  const ineligible = async () => new Response('<p>Éligibilité PEA <strong>Not eligible to PEA</strong></p>');
  assert.equal((await peaResults([sanofi], ineligible, options))[sanofi].status, 'ineligible');
  assert.equal((await peaResults([sanofi], fetcher, options))[sanofi].status, 'ineligible');
});

test('the homepage can request six verified matches without changing the Ideas limit', async () => {
  const candidates = Array.from({ length: 8 }, (_, index) => ({ isin: 'fixture-' + index }));
  const lookup = async ids => Object.fromEntries(ids.map(isin => [isin, { status: 'eligible' }]));
  const home = await findEligibleCandidates(candidates, lookup, () => true, 6);
  assert.deepEqual(home.matches.map(match => match.item), candidates.slice(0, 6));
  const ideas = await findEligibleCandidates(candidates, lookup);
  assert.deepEqual(ideas.matches.map(match => match.item), candidates.slice(0, 5));
});
