import assert from 'node:assert/strict';
import test from 'node:test';
import { homeCandidates, moveSincePublication } from '../home-signals.mjs';

const now = Date.parse('2026-12-06T14:00:00Z');
const buy = { market: 'FR', issuer: 'Exemple', isin: 'FR0000130809', owner: 'Camille', leadership: true,
  isShare: true, code: 'P', shares: 12, price: 4, currency: 'EUR', date: '2026-12-01', published: '2026-12-02T18:00:00Z' };

test('home selects recent published purchases and preserves opposing sales within the context window', () => {
  const rows = [buy, { ...buy, code: 'S', isin: null }, { ...buy, code: 'S', date: '2026-11-16', published: '2026-11-17T17:00:00Z' },
    { ...buy, issuer: 'Ancien', isin: 'FR0014003TT8', date: '2026-11-20', published: '2026-11-21T17:00:00Z' }];
  const [candidate, extra] = homeCandidates(rows, now);
  assert.equal(extra, undefined);
  assert.equal(candidate.recentBuys.length, 1);
  assert.equal(candidate.sales.length, 1);
  assert.equal(candidate.unidentifiedSales.length, 1);
});

test('changes use the first closing session strictly after publication', () => {
  const bars = [{timestamp: '2026-12-02T00:00:00+01:00', close: 90},
    {timestamp: '2026-12-03T00:00:00+01:00', close: 100}, {timestamp: '2026-12-04T00:00:00+01:00', close: 108}];
  assert.equal(moveSincePublication(bars, buy.published).change, 8);
  assert.equal(moveSincePublication(bars.slice(0, 2), buy.published), null);
});
