import assert from 'node:assert/strict';
import test from 'node:test';
import { parseWatchSnapshot, previewWatchImport, saveWatchImport } from '../watch-import.mjs';
import { watchStorage } from '../watch-export.mjs';

const company = { market: 'FR', issuer: 'Société   Générale', side: 'P',
  minimum: 500, since: 500, currency: 'EUR', seenIds: ['origin'] };
const snapshot = watches => ({ schema_version: 1, source: 'vigie-marche-mon-suivi', records: { watches } });

test('preserves local settings and unions known read alert IDs on a duplicate watch', () => {
  const original = { ...company, issuer: 'SOCIETE GENERALE', side: 'S', minimum: 800, seenIds: ['local'] };
  const data = new Map([[watchStorage, JSON.stringify([original])]]);
  const storage = { getItem: key => data.get(key), setItem: (key, value) => data.set(key, value) };
  const imports = parseWatchSnapshot(snapshot([company, { ...company, market: 'US', currency: 'USD' }]));
  const found = previewWatchImport(storage, imports);
  assert.equal(found.added, 1);
  assert.equal(found.read, 1);
  assert.deepEqual(found.watches[0], { ...original, seenIds: ['local', 'origin'] });
  assert.deepEqual(JSON.parse(data.get(watchStorage)), [original]);
  saveWatchImport(storage, found);
  assert.deepEqual(previewWatchImport(storage, imports), { watches: found.watches, added: 0, read: 0 });
});

test('rejects malformed watch data', () => {
  assert.throws(() => parseWatchSnapshot(snapshot([{ ...company, seenIds: [null] }])), /invalide/);
  assert.throws(() => parseWatchSnapshot({ ...snapshot([]), schema_version: 2 }), /v1/);
});
