import test from 'node:test';
import assert from 'node:assert/strict';
import { companyBrief } from '../company-brief.mjs';

const rows = [
  { code: 'S', owner: 'Alice', accession: 'a', planned: true },
  { code: 'S', owner: 'Bob', accession: 'b', planned: true },
  { code: 'P', owner: 'Charlie', accession: 'c' },
];

test('company brief describes the selected company and current filter', () => {
  const all = companyBrief(rows, 'trades', 30, 'Arcus');
  assert.match(all.summary, /Arcus.*30 derniers jours.*3 opérations/);
  assert.match(all.context, /1 achat, 2 ventes · 3 dépôts · 3 déclarants/);
  assert.match(all.reading, /Achats et ventes/);
  const sales = companyBrief(rows, 'S', 7, 'Autre société');
  assert.match(sales.summary, /Autre société.*7 derniers jours.*2 opérations/);
  assert.match(sales.context, /0 achats, 2 ventes · 2 dépôts/);
  assert.match(sales.reading, /sous plan/);
});

test('company brief handles empty period and empty filter separately', () => {
  assert.match(companyBrief([], 'all', 90, 'A').context, /Aucun dépôt/);
  assert.match(companyBrief(rows, 'M', 30, 'A').context, /D’autres types/);
});
