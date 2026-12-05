import { getAmfFeed } from './amf.mjs';
import { getFeed } from './edgar.mjs';
import archive from './archive.mjs';
import { readLatestSaved, saveDisclosures } from './history-store.mjs';
import { mergeDisclosures } from './history.mjs';

const loaders = { FR: getAmfFeed, US: getFeed };
const refreshInterval = 30_000;
const leaseDuration = 55_000;
const localFeed = { FR: null, US: null };

function visibleFeed(data, previous = []) {
  const { known, through, gap, pending, ...status } = data;
  const rows = mergeDisclosures(previous, data.rows);
  const filings = new Set([...new Set(rows.map(row => row.accession))].slice(0, 20));
  return { ...status, rows: rows.filter(row => filings.has(row.accession)), pendingCount: pending?.length ?? 0,
    coverageGap: Boolean(gap), incompleteDetails: rows.some(row => filings.has(row.accession) && row.code === 'notice') };
}

async function readSnapshot(db, market) {
  return db.prepare('SELECT payload, checked_at, attempted_at, last_error FROM vigie_feed_snapshots WHERE market = ?1').bind(market).first();
}

export async function collectMarket(db, market, snapshot) {
  const attempt = Date.now();
  if (db) {
    const result = await db.prepare(`INSERT INTO vigie_feed_snapshots (market, attempted_at)
      VALUES (?1, ?2)
      ON CONFLICT(market) DO UPDATE SET attempted_at = excluded.attempted_at, last_error = NULL
      WHERE vigie_feed_snapshots.attempted_at <= ?3 AND (
        vigie_feed_snapshots.attempted_at <= COALESCE(vigie_feed_snapshots.checked_at, 0)
        OR vigie_feed_snapshots.last_error IS NOT NULL OR vigie_feed_snapshots.attempted_at <= ?4
      )`).bind(market, attempt, attempt - refreshInterval, attempt - leaseDuration).run();
    if (!result.meta.changes) return { market, alreadyRefreshing: true };
  }
  try {
    if (db && !snapshot) snapshot = await readSnapshot(db, market);
    const saved = snapshot?.payload ? JSON.parse(snapshot.payload) : {};
    const previous = saved.rows ?? [];
    const data = await loaders[market](fetch, previous, {
      through: saved.through ?? saved.checkedAt, pending: saved.pending, known: saved.known,
    });
    if (!Array.isArray(data.rows) || data.stale) throw new Error(data.reason ?? 'Flux indisponible');
    await saveDisclosures(db, market, data.rows);
    const visible = visibleFeed(data, previous);
    if (db) {
      const { known, pending, through, gap } = data;
      const payload = { ...visible, known, pending, through, gap };
      await db.prepare(`UPDATE vigie_feed_snapshots SET payload = ?1, checked_at = ?2, last_error = NULL
        WHERE market = ?3 AND attempted_at = ?4`).bind(JSON.stringify(payload), Date.parse(data.checkedAt), market, attempt).run();
    }
    const result = { market, rows: data.rows.length, pending: visible.pendingCount,
      incomplete: visible.coverageGap, checkedAt: data.checkedAt };
    if (result.incomplete || data.failures) console.warn('Collecte partielle', JSON.stringify(result), data.failures ?? 0);
    return result;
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
      const previous = localFeed[market]?.rows ?? (db ? await readLatestSaved(db, market).catch(() => []) : []);
      localFeed[market] = visibleFeed(data, previous);
      return localFeed[market];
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
    const { pending, known, through, gap, ...visible } = JSON.parse(snapshot.payload);
    return {
      ...visible,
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
