import { companyKey } from './history.mjs';
import { watchSnapshot, watchStorage } from './watch-export.mjs';

export const watchImportEvent = 'vigie:watch-imported';

export function parseWatchSnapshot(snapshot) {
  const rows = snapshot.records?.watches;
  if (snapshot.schema_version !== 1 || snapshot.source !== 'vigie-marche-mon-suivi' ||
      !Array.isArray(rows) || rows.length > 2000) throw new Error('Choisissez un export Mon suivi au format v1.');
  return rows.map((row, index) => {
    const side = row?.side ?? 'all';
    const minimum = row?.minimum ?? 0;
    const currency = row?.currency ?? (row?.market === 'FR' ? 'EUR' : 'USD');
    const since = row?.since ?? 0;
    const seenIds = row?.seenIds ?? [];
    if (!['US', 'FR'].includes(row?.market) || typeof row.issuer !== 'string' || !row.issuer.trim() ||
        row.issuer.length > 500 || !['all', 'P', 'S'].includes(side) ||
        !Number.isFinite(minimum) || minimum < 0 || !['EUR', 'USD', 'GBP', 'CHF'].includes(currency) ||
        !Number.isSafeInteger(since) || since < 0 || since > 8640000000000000 ||
        !Array.isArray(seenIds) || seenIds.length > 10000 ||
        seenIds.some(id => typeof id !== 'string' || !id || id.length > 600)) {
      throw new Error('Suivi ' + (index + 1) + ' invalide.');
    }
    return { market: row.market, issuer: row.issuer, side, minimum, currency, since, seenIds: [...new Set(seenIds)] };
  });
}

export function previewWatchImport(storage, imports) {
  const existing = watchSnapshot(storage).records.watches;
  if (existing.some(row => !['US', 'FR'].includes(row?.market) || typeof row.issuer !== 'string' ||
    (row.seenIds != null && !Array.isArray(row.seenIds)))) throw new Error('Le suivi local est illisible.');
  const current = new Map(existing.map(row => [companyKey(row.market, row.issuer), row]));
  let added = 0;
  let read = 0;
  for (const candidate of imports) {
    const key = companyKey(candidate.market, candidate.issuer);
    const saved = current.get(key);
    if (!saved) {
      current.set(key, candidate);
      added++;
      continue;
    }
    const before = saved.seenIds ?? [];
    const seenIds = [...new Set([...before, ...candidate.seenIds])];
    if (seenIds.length <= before.length) continue;
    current.set(key, { ...saved, seenIds });
    read += seenIds.length - before.length;
  }
  return { watches: [...current.values()], added, read };
}

export function saveWatchImport(storage, preview) {
  storage.setItem(watchStorage, JSON.stringify(preview.watches));
}
