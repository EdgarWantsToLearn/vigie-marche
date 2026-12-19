import assert from 'node:assert/strict';
import test from 'node:test';
import { declarationBrief } from '../declaration-brief.mjs';

const base = { market: 'FR', accession: '2026DD1137000', id: '2026DD1137000:0', issuer: 'Exemple', isin: 'FR0000000001', code: 'P', owner: 'Alice', date: '2026-12-10', published: '2026-12-12T10:00:00Z' };

test('an isolated purchase stays descriptive', () => {
  const result = declarationBrief(base, [base]);
  assert.match(result.summary, /achat/i);
  assert.match(result.context, /aucune autre opération/i);
  assert.match(result.quality, /couverture partielle/i);
});

test('different buyers and an opposing sale are both disclosed', () => {
  const rows = [base,
    { ...base, accession: '2026DD1137001', id: '2026DD1137001:0', owner: 'Bob', date: '2026-12-09' },
    { ...base, accession: '2026DD1137002', id: '2026DD1137002:0', owner: 'Chloé', code: 'S', date: '2026-12-08' }];
  const result = declarationBrief(base, rows);
  assert.match(result.context, /1 autre achat/i);
  assert.match(result.context, /1 autre vente/i);
  assert.match(result.context, /2 autres déclarants/i);
});

test('a mixed filing is not labelled as a simple buy', () => {
  const result = declarationBrief(base, [base, { ...base, id: '2026DD1137000:1', code: 'S' }]);
  assert.match(result.summary, /1 achat et 1 vente/i);
});

test('a corrected filing and plan are named', () => {
  const result = declarationBrief({ ...base, correction: true, planned: true }, [base]);
  assert.match(result.quality, /rectificatif/i);
  assert.match(result.quality, /plan/i);
});

test('unknown identity and absent execution day stay explicit', () => {
  const row = { ...base, isin: null, date: null };
  const result = declarationBrief(row, [row]);
  assert.match(result.quality, /cotation hors du référentiel/i);
  assert.match(result.quality, /date d’exécution non renseignée/i);
  assert.equal(result.identityStatus, 'missing');
});

test('US context keeps stock classes separate and limits the window', () => {
  const us = { ...base, market: 'US', accession: '0000000001-26-000001', id: '0000000001-26-000001:0', issuerCik: '0001652044', ticker: 'GOOGL', security: 'Class A Common Stock', isin: null };
  const rows = [us,
    { ...us, accession: '0000000001-26-000002', id: '0000000001-26-000002:0', ticker: 'GOOG' },
    { ...us, accession: '0000000001-26-000003', id: '0000000001-26-000003:0', date: '2026-10-01' },
    { ...us, accession: '0000000001-26-000004', id: '0000000001-26-000004:0', code: 'S', date: '2026-12-11' }];
  assert.match(declarationBrief(us, rows).context, /0 autres achats et 1 autre vente/);
  assert.equal(declarationBrief(us, rows).identityStatus, 'usable');
});

test('only a catalogue-verified French instrument offers the returns link', () => {
  assert.equal(declarationBrief({ ...base, isin: 'FR0000130809' }, []).identityStatus, 'usable');
  assert.equal(declarationBrief({ ...base, isin: 'FR0012345678' }, []).identityStatus, 'missing');
});

test('the selected operation explains its amount, dates and filing without attributing all rows to one owner', () => {
  const selected = { ...base, market: 'US', accession: '0000000001-26-000001', id: '0000000001-26-000001:0', owner: 'Markus Richard', code: 'S', shares: 1000, price: 12.5, currency: 'USD', planned: true, isShare: true };
  const filing = [selected, { ...selected, id: '0000000001-26-000001:1', owner: 'Another owner' }, { ...selected, id: '0000000001-26-000001:2' }];
  const result = declarationBrief(selected, filing);
  assert.match(result.summary, /Markus Richard/);
  assert.match(result.summary, /1[\s\u202f]000 actions/);
  assert.match(result.summary, /12[\s\u202f]500/);
  assert.match(result.summary, /2 jours après/);
  assert.match(result.summary, /3 ventes au total/);
  assert.doesNotMatch(result.summary, /3 ventes par Markus Richard/);
  assert.match(result.quality, /plan 10b5-1/);
});

test('nearby operations distinguish filings already public from later disclosures and the same owner', () => {
  const selected = { ...base, market: 'US', accession: '0000000001-26-000001', id: '0000000001-26-000001:0', issuerCik: '0000000001', ticker: 'EXMP', code: 'S', published: '2026-12-12T10:00:00Z' };
  const earlier = { ...selected, accession: '0000000001-26-000002', id: '0000000001-26-000002:0', published: '2026-12-11T10:00:00Z', date: '2026-12-09' };
  const later = { ...selected, accession: '0000000001-26-000003', id: '0000000001-26-000003:0', published: '2026-12-14T10:00:00Z', date: '2026-12-11', owner: 'Bob' };
  const result = declarationBrief(selected, [selected, earlier, later]);
  assert.match(result.context, /2 autres ventes/);
  assert.match(result.context, /2 autres dépôts/);
  assert.match(result.context, /1 opération était déjà publiée/);
  assert.match(result.context, /1 a été publiée ensuite/);
  assert.match(result.context, /même déclarant.*1/i);
});

test('a dense run of sales reports distinct deposits and owners, not a generic signal', () => {
  const selected = { ...base, market: 'US', accession: '0000000001-26-000001', id: '0000000001-26-000001:0', owner: 'Markus Richard', issuerCik: '0000000001', ticker: 'EXMP', code: 'S', planned: true };
  const rows = [selected, ...Array.from({ length: 15 }, (_, index) => ({
    ...selected, accession: `0000000001-26-00000${Math.floor(index / 3) + 2}`,
    id: `0000000001-26-00000${Math.floor(index / 3) + 2}:${index % 3}`,
    owner: index % 6 === 0 ? 'Markus Richard' : `Other ${index % 5}`,
    published: '2026-12-13T10:00:00Z',
  }))];
  const result = declarationBrief(selected, rows);
  assert.match(result.context, /15 autres ventes dans 5 autres dépôts/);
  assert.match(result.context, /Même déclarant : 3 autres opérations/);
  assert.doesNotMatch(result.summary, /15 ventes/);
  assert.match(result.reading, /ventes.*sous plan/i);
  assert.match(result.reading, /ne suffit pas/i);
});

test('publication delay uses the market day rather than the UTC date', () => {
  const us = { ...base, market: 'US', published: '2026-12-19T01:41:00Z', date: '2026-12-18' };
  assert.match(declarationBrief(us, [us]).summary, /publié le jour de l’opération/i);
});
