import initialHistory from './history-seed.json' with { type: 'json' };
import { disclosureGroups, mergeDisclosures, publishedWithin } from './history.mjs';

const save = `INSERT INTO vigie_disclosures (market, accession, published, detail, payload)
  VALUES (?1, ?2, ?3, ?4, ?5)
  ON CONFLICT(market, accession) DO UPDATE SET
    published=excluded.published, detail=excluded.detail, payload=excluded.payload
  WHERE excluded.detail >= vigie_disclosures.detail AND excluded.payload != vigie_disclosures.payload`;
const lastStored = { FR: null, US: null };
const recentInMemory = { FR: [], US: [] };

export async function saveDisclosures(db, market, rows = []) {
  if (!rows.length) return;
  recentInMemory[market] = publishedWithin(mergeDisclosures(recentInMemory[market], rows), 90);
  if (!db || lastStored[market] === rows) return;
  const statements = [...disclosureGroups(rows)].map(([accession, disclosure]) => db.prepare(save).bind(
    market, accession, new Date(disclosure[0].published).toISOString(),
    Number(disclosure.some(row => row.code !== 'notice')), JSON.stringify(disclosure),
  ));
  await db.batch(statements);
  lastStored[market] = rows;
}

export async function readHistory(db, market) {
  const cutoff = new Date(Date.now() - 90 * 86_400_000).toISOString();
  let records = [];
  let storage = db ? 'persistent' : 'session';
  if (db) {
    try {
      const result = await db.prepare(
        'SELECT payload FROM vigie_disclosures WHERE market = ?1 AND published >= ?2 ORDER BY published DESC LIMIT 5000'
      ).bind(market, cutoff).all();
      records = result.results.flatMap(record => JSON.parse(record.payload));
    } catch (error) {
      storage = 'session';
      console.error('Historique indisponible', error.message);
    }
  }
  const seed = initialHistory[market]?.length ? initialHistory[market] : [];
  return { rows: publishedWithin(mergeDisclosures(seed, records, recentInMemory[market]), 90), storage, sampled: true };
}

export async function readLatestSaved(db, market) {
  const result = await db.prepare(
    'SELECT payload FROM vigie_disclosures WHERE market = ?1 ORDER BY published DESC LIMIT 20'
  ).bind(market).all();
  return result.results.flatMap(record => JSON.parse(record.payload));
}
