import archive from './archive.mjs';
import initialHistory from './history-seed.json' with { type: 'json' };
import { disclosureGroups, mergeDisclosures, publishedWithin } from './history.mjs';

const save = `INSERT INTO vigie_disclosures (market, accession, published, detail, payload)
  VALUES (?1, ?2, ?3, ?4, ?5)
  ON CONFLICT(market, accession) DO UPDATE SET
    published=excluded.published, detail=excluded.detail,
    payload=(SELECT json_group_array(json_set(value, '$.firstSeen',
      COALESCE(json_extract(vigie_disclosures.payload, '$[0].firstSeen'), vigie_disclosures.published)))
      FROM json_each(excluded.payload))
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
  return { rows: publishedWithin(mergeDisclosures(seed, recentInMemory[market], records), 90), storage, sampled: true };
}

export async function readDisclosure(db, market, accession) {
  const saved = await db?.prepare(
    'SELECT payload FROM vigie_disclosures WHERE market = ?1 AND accession = ?2'
  ).bind(market, accession).first();
  const matches = rows => rows.filter(row => row.accession === accession);
  return mergeDisclosures(
    market === 'US' ? matches(archive) : [],
    matches(initialHistory[market] ?? []),
    matches(recentInMemory[market] ?? []),
    saved ? JSON.parse(saved.payload) : [],
  );
}

export async function readDeclaration(db, { market, accession, id }) {
  const rows = await readDisclosure(db, market, accession);
  return id === accession ? rows : rows.filter(row => row.id === id);
}

export async function readLatestSaved(db, market) {
  const result = await db.prepare(
    'SELECT payload FROM vigie_disclosures WHERE market = ?1 ORDER BY published DESC LIMIT 20'
  ).bind(market).all();
  return result.results.flatMap(record => JSON.parse(record.payload));
}
