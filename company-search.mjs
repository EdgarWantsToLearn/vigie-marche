import { normalize } from './analysis.mjs';

const clean = value => normalize(String(value ?? '').trim());

export function searchVerifiedInstruments(query, catalog, limit = 8) {
  const term = clean(query);
  if (!term) return [];
  return catalog.map(item => {
    const name = clean(item.name);
    const ticker = clean(item.ticker);
    const isin = clean(item.isin);
    const score = ticker === term || isin === term ? 0
      : name === term ? 1
        : name.startsWith(term) || ticker.startsWith(term) || isin.startsWith(term) ? 2
          : [name, ticker, isin].some(value => value.includes(term)) ? 3 : Infinity;
    return { item, score };
  }).filter(result => Number.isFinite(result.score))
    .sort((a, b) => a.score - b.score || a.item.name.localeCompare(b.item.name))
    .slice(0, limit).map(result => result.item);
}

export function hasRecentFiling(instrument, rows, now = Date.now(), days = 30) {
  const start = now - days * 86_400_000;
  return rows.some(row => {
    const published = Date.parse(row.published);
    if (!Number.isFinite(published) || published < start || published > now) return false;
    return instrument.isin ? row.isin === instrument.isin
      : row.ticker === instrument.ticker && String(row.issuerCik ?? '').padStart(10, '0') === instrument.issuerCik;
  });
}

export function catalogCompanyPath(instrument) {
  const market = instrument.isin ? 'FR' : 'US';
  const identifier = instrument.isin ? '/' + instrument.isin : '/ticker/' + instrument.ticker;
  return '#societe/' + market + '/' + encodeURIComponent(instrument.name) + identifier + '/cotation';
}
