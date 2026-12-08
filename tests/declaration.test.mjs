import assert from 'node:assert/strict';
import test from 'node:test';
import { declarationFromHash, declarationPath, declarationUrl } from '../declaration.mjs';
import { readDisclosure } from '../history-store.mjs';

test('operations in the same filing keep distinct direct links', () => {
  const accession = '2026DD1137000';
  for (const index of [0, 1]) {
    const id = accession + ':' + index;
    assert.deepEqual(declarationFromHash(declarationPath('FR', id)), { market: 'FR', accession, id });
  }

  const us = { accession: '0002025230-26-000008', id: '0002025230-26-000008:1' };
  const path = declarationPath('US', us.id);
  assert.deepEqual(declarationFromHash(path), { market: 'US', ...us });
  assert.equal(declarationFromHash(path.replace('/US/', '/FR/')), null);
  assert.equal(declarationFromHash('#declaration/FR/2026DD1137000%ZZ'), null);
  assert.equal(declarationFromHash('#declaration/FR/2026DD1137000')?.id, accession);
});

test('direct links query the saved filing by market and accession without a date cutoff', async () => {
  const accession = '2020DD123456';
  const rows = [
    { accession, id: accession + ':0', code: 'P', published: '2020-02-01T10:00:00Z' },
    { accession, id: accession + ':1', code: 'S', published: '2020-02-01T10:00:00Z' },
  ];
  const db = {
    prepare(sql) {
      assert.match(sql, /WHERE market = \?1 AND accession = \?2$/);
      return {
        bind(market, key) {
          assert.deepEqual([market, key], ['FR', accession]);
          return { first: () => ({ payload: JSON.stringify(rows) }) };
        },
      };
    },
  };
  assert.deepEqual(await readDisclosure(db, 'FR', accession), rows);
});

test('direct links also resolve filings included in the bundled reference data', async () => {
  const accession = '0001065088-26-000237';
  const rows = await readDisclosure(null, 'US', accession);
  assert.ok(rows.some(row => row.id === accession + ':0'));
  assert.deepEqual(await readDisclosure(null, 'FR', '1999DD123456'), []);
});

test('a shared link selects the exact operation without carrying the current page search', () => {
  const href = declarationUrl('https://vigie.example.test/?private=example#accueil', 'FR', '2026DD1137000:1');
  assert.equal(href, 'https://vigie.example.test/#declaration/FR/2026DD1137000%3A1');
  assert.equal(declarationFromHash(new URL(href).hash).id, '2026DD1137000:1');
});
