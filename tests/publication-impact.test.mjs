import test from 'node:test';
import assert from 'node:assert/strict';
import { publicationImpact } from '../publication-impact.mjs';

test('starts after publication, aligns benchmark sessions, and leaves incomplete horizons blank', () => {
  const stock = Array.from({length: 7}, (_, i) => ({timestamp: new Date(Date.UTC(2026, 0, i + 2)).toISOString(), close: 100 + i * 10}));
  const index = stock.map((bar, i) => ({...bar, close: 200 + i * 5}));
  const result = publicationImpact([{accession:'x', published:'2026-01-02T18:00:00Z', date:'2026-01-01', code:'P'}], stock, index, 'US')[0];
  assert.equal(result.baseline, '2026-01-03');
  assert.equal(result.executed, '2026-01-01');
  assert.equal(result.horizons[1].day, '2026-01-04');
  assert.equal(result.horizons[20], null);
});

test('counts one event per filing and ignores non-buy/sell operations', () => {
  const rows = [{accession:'a', published:'2026-01-02', code:'P'}, {accession:'a', published:'2026-01-02', code:'S'}, {accession:'b', published:'2026-01-02', code:'M'}];
  assert.equal(publicationImpact(rows, [], [], 'FR').length, 1);
});
