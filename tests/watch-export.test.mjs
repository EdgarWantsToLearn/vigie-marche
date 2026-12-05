import assert from 'node:assert/strict';
import test from 'node:test';
import { watchSnapshot, watchStorage } from '../watch-export.mjs';

test('preserves local Mon suivi settings and seen alert IDs', () => {
  const watches = [{ market: 'FR', issuer: 'Société', side: 'P', minimum: 2000, currency: 'EUR', since: 500, seenIds: ['a'] }];
  const snapshot = watchSnapshot({
    getItem(key) {
      assert.equal(key, watchStorage);
      return JSON.stringify(watches);
    },
  }, new Date('2024-01-01T00:00:00Z'));
  assert.deepEqual(snapshot, {
    schema_version: 1, source: 'vigie-marche-mon-suivi',
    exported_at: '2024-01-01T00:00:00.000Z', records: { watches },
  });
});

test('distinguishes empty local storage from corrupt data', () => {
  assert.deepEqual(watchSnapshot({ getItem: () => null }).records.watches, []);
  assert.throws(() => watchSnapshot({ getItem: () => '{]' }), SyntaxError);
  assert.throws(() => watchSnapshot({ getItem: () => '{}' }), TypeError);
});
