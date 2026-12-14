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
  assert.equal(result.horizonStatus[20], 'pending');
});

test('marks a missing benchmark session as missing data, not a future horizon', () => {
  const bars = ['2026-01-02', '2026-01-03', '2026-01-04'].map(timestamp => ({ timestamp, close: 100 }));
  const result = publicationImpact([{ accession: 'a', published: '2026-01-02', code: 'P' }], bars, bars.slice(0, 2), 'US')[0];
  assert.equal(result.horizonStatus[1], 'missing');
});

test('counts one event per filing and ignores non-buy/sell operations', () => {
  const rows = [{accession:'a', published:'2026-01-02', code:'P', owner:'Alice'}, {accession:'a', published:'2026-01-02', code:'S', owner:'Bob'}, {accession:'b', published:'2026-01-02', code:'M'}];
  assert.equal(publicationImpact(rows, [], [], 'FR').length, 1);
  assert.equal(publicationImpact(rows, [], [], 'FR')[0].side, 'mixed');
  assert.equal(publicationImpact(rows, [], [], 'FR')[0].operations, 2);
  assert.deepEqual(publicationImpact(rows, [], [], 'FR')[0].owners, ['Alice', 'Bob']);
});

test('uses the stated filing day for date-only 13F publications', () => {
  const bars = [{timestamp:'2026-11-16T00:00:00-05:00',close:100},{timestamp:'2026-11-17T00:00:00-05:00',close:101},{timestamp:'2026-11-18T00:00:00-05:00',close:102}];
  const result = publicationImpact([{accession:'13f',published:'2026-11-16',code:'P'}],bars,bars,'US')[0];
  assert.equal(result.baseline,'2026-11-17');
  assert.equal(result.horizons[1].excess,0);
});

test('computes 1, 5 and 20 trading-session returns and benchmark gaps from the first later close', () => {
  const days = Array.from({ length: 22 }, (_, i) => `2026-01-${String(i + 2).padStart(2, '0')}`);
  const stock = days.map((timestamp, i) => ({ timestamp, close: 100 + i * 2 }));
  const index = days.map((timestamp, i) => ({ timestamp, close: 200 + i }));
  const result = publicationImpact([{ accession: 'a', published: '2026-01-02T18:00:00Z', code: 'P' }], stock, index, 'US')[0];
  assert.equal(result.baseline, '2026-01-03');
  for (const n of [1, 5, 20]) {
    const expectedStock = ((102 + n * 2) / 102 - 1) * 100;
    const expectedIndex = ((201 + n) / 201 - 1) * 100;
    assert.ok(Math.abs(result.horizons[n].stock - expectedStock) < 1e-10);
    assert.ok(Math.abs(result.horizons[n].excess - (expectedStock - expectedIndex)) < 1e-10);
  }
});
