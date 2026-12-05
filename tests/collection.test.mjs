import test from 'node:test';
import assert from 'node:assert/strict';
import { readAmfEntries } from '../amf.mjs';
import { getFeed } from '../edgar.mjs';
import { matchingAlerts, withoutReplacedDuplicates } from '../history.mjs';
import { prepareCollection, finishCollection } from '../collection.mjs';

const now = Date.parse('2026-12-05T16:30:00Z');
const initial = { published: '2026-12-03T00:00:00.000Z', date: '2026-12-01',
  accession: 'original', id: 'original:0', owner: 'Camille', issuer: 'Exemple', market: 'FR',
  code: 'P', isShare: true, leadership: true, shares: 12, price: 10, currency: 'EUR', security: 'Action' };

test('AMF retains the published notices beyond the display limit', () => {
  const items = Array.from({ length: 25 }, (_, index) => `<item><title>Émetteur</title><link>https://bdif.amf-france.org/fr/details/2026DD${index}</link><pubDate>Sat, 05 Dec 2026 15:00:00 GMT</pubDate></item>`).join('');
  assert.equal(readAmfEntries('<rss><channel>' + items + '</channel></rss>').length, 25);
});

test('SEC follows the next page when the checkpoint precedes the first full page', async () => {
  const entry = index => `<entry><link href="https://www.sec.gov/Archives/edgar/data/1/000000000126${String(index).padStart(6,'0')}/0000000001-26-${String(index).padStart(6,'0')}-index.htm"/><updated>2026-12-05T15:00:00Z</updated></entry>`;
  const pages = [];
  const fetcher = async address => {
    const url = new URL(address);
    if (url.pathname.endsWith('browse-edgar')) {
      const start = Number(url.searchParams.get('start'));
      pages.push(start);
      return new Response('<feed>' + (start ? '' : Array.from({length:100}, (_, i) => entry(i+1)).join('')) + '</feed>');
    }
    return new Response('<ownershipDocument><documentType>4</documentType></ownershipDocument>');
  };
  const currentTime = Date.now();
  const result = await getFeed(async address => {
    const response = await fetcher(address);
    return new Response((await response.text()).replaceAll('2026-12-05T15:00:00Z', new Date(currentTime - 300_000).toISOString()));
  }, [], { through: new Date(currentTime - 7_200_000).toISOString() });
  assert.deepEqual(pages, [0, 100]);
  assert(result.pending.length > 50);
  assert.equal(result.stale, undefined);
});

test('edits to quantity replace the original when the amendment names it', () => {
  const revised = { ...initial, shares: 8, accession: 'update', id: 'update:0', correction: true,
    published: '2026-12-04T00:00:00Z', replaces: 'original' };
  const unrelated = { ...initial, accession: 'other', id: 'other:0' };
  assert.deepEqual(withoutReplacedDuplicates([initial, unrelated, revised]), [unrelated, revised]);
});

test('a late ingestion can trigger a recently configured alert', () => {
  const watch = { market: 'FR', issuer: initial.issuer, side: 'all', since: now };
  assert.equal(matchingAlerts([watch], [initial]).length, 0);
  assert.equal(matchingAlerts([watch], [{ ...initial, firstSeen: new Date(now + 1000).toISOString() }]).length, 1);
});

test('incomplete collections persist the queue and preserve the original discovery time', () => {
  const recent = new Date(Date.now() - 15000).toISOString();
  const old = [{ accession: 'retry', published: recent, firstSeen: recent }];
  const state = { pending: old, through: recent };
  const entries = [{ accession: 'retry', published: recent }, { accession: 'new', published: recent }];
  const collection = prepareCollection(entries, [], state, 20);
  const saved = finishCollection(collection, [entries[1]], recent, true);
  assert.deepEqual(saved.pending, old);
  assert.deepEqual(saved.known, [['new', recent]]);
  assert.equal(saved.through, recent);
  assert.equal(saved.gap, true);
});
