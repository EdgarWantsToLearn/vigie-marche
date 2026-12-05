import { getAmfFeed } from './amf.mjs';
import { getFeed } from './edgar.mjs';
import archive from './archive.mjs';
import { readLatestSaved, saveDisclosures } from './history-store.mjs';

const loaders = { FR: getAmfFeed, US: getFeed };
const refreshInterval = 30_000;

async function readSnapshot(db, market) {
  return db.prepare('SELECT payload, checked_at, attempted_at, last_error FROM vigie_feed_snapshots WHERE market = ?1').bind(market).first();
}

export async function collectMarket(db, market, snapshot) {
  const attempt = Date.now();
  if (db) {
    const result = await db.prepare(`INSERT INTO vigie_feed_snapshots (market, attempted_at)
      VALUES (?1, ?2)
      ON CONFLICT(market) DO UPDATE SET attempted_at = excluded.attempted_at, last_error = NULL
      WHERE vigie_feed_snapshots.attempted_at <= ?3`).bind(market, attempt, attempt - refreshInterval).run();
    if (!result.meta.changes) return { market, alreadyRefreshing: true };
  }
  try {
    if (db && !snapshot) snapshot = await readSnapshot(db, market);
    const previous = snapshot?.payload ? JSON.parse(snapshot.payload).rows : [];
    const data = await loaders[market](fetch, previous);
    if (!Array.isArray(data.rows) || data.stale) throw new Error(data.reason ?? 'Flux indisponible');
    await saveDisclosures(db, market, data.rows);
    if (db) {
      await db.prepare(`UPDATE vigie_feed_snapshots SET payload = ?1, checked_at = ?2, last_error = NULL
        WHERE market = ?3 AND attempted_at = ?4`).bind(JSON.stringify(data), Date.parse(data.checkedAt), market, attempt).run();
    }
    return { market, rows: data.rows.length };
  } catch (error) {
    console.warn('Actualisation ' + market + ' : ' + error.message);
    if (db) {
      await db.prepare('UPDATE vigie_feed_snapshots SET last_error = ?1 WHERE market = ?2 AND attempted_at = ?3')
        .bind(String(error.message).slice(0, 250), market, attempt).run();
    }
    return { market, error: 'Flux indisponible' };
  }
}

export async function readMarket(db, market, ctx, request) {
  if (!db || !ctx) {
    const data = await loaders[market]();
    if (Array.isArray(data.rows)) {
      await saveDisclosures(db, market, data.rows).catch(error => console.error('Historique ' + market, error.message));
      return data;
    }
    return { rows: market === 'US' ? archive : [], archive: market === 'US', stale: true };
  }
  const snapshot = await readSnapshot(db, market);
  const due = !snapshot || Date.now() - snapshot.attempted_at >= refreshInterval;
  const active = !due && snapshot.attempted_at > (snapshot.checked_at ?? 0) && !snapshot.last_error;
  if (due && request.method === 'GET') {
    ctx.waitUntil(collectMarket(db, market, snapshot).catch(error => console.error('Archivage ' + market, error.message)));
  }
  if (snapshot?.payload) {
    return {
      ...JSON.parse(snapshot.payload),
      stale: Boolean(snapshot.last_error) || Date.now() - snapshot.checked_at > refreshInterval * 2,
      refreshing: due || active,
    };
  }
  const saved = await readLatestSaved(db, market);
  return {
    rows: saved.length ? saved : market === 'US' ? archive : [],
    stale: true, archive: !saved.length && market === 'US', refreshing: due || active,
  };
}
