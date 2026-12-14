import test from 'node:test';
import assert from 'node:assert/strict';
import { filterCompanyRows, matchesCompanySearch } from '../company-filter.mjs';
import { publicationImpact } from '../publication-impact.mjs';

test('company operation filter also scopes the publication impact events', () => {
  const rows = [
    { accession: 'buy', published: '2026-01-02', code: 'P' },
    { accession: 'sell', published: '2026-01-03', code: 'S' },
    { accession: 'plan', published: '2026-01-04', code: 'M' },
  ];
  for (const [kind, expected] of [['all', ['buy', 'sell']], ['trades', ['buy', 'sell']], ['P', ['buy']], ['S', ['sell']]]) {
    const visible = filterCompanyRows(rows, kind);
    assert.deepEqual(publicationImpact(visible, [], [], 'US').map(event => event.accession).sort(), expected);
  }
});

test('company search finds a French filing by verified ticker or ISIN', () => {
  const filing = { issuer: 'Dassault Systèmes', isin: 'FR0014003TT8' };
  assert.equal(matchesCompanySearch(filing, 'DSY'), true);
  assert.equal(matchesCompanySearch(filing, 'FR0014003TT8'), true);
  assert.equal(matchesCompanySearch(filing, 'dassault'), true);
  assert.equal(matchesCompanySearch(filing, 'NVDA'), false);
});
