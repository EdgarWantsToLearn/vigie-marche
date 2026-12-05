import { validIsin } from './isin.mjs';
import { knownVenue, peaMarketPage, recentPeaReference, sp500Pea } from './pea-reference.mjs';

const origin = 'https://live.euronext.com/fr/ajax/getFactsheetInfoBlock/';
const cache = new Map();
const maxBatch = 12;

export function readPeaFlag(html) {
  const flag = html.match(/<p>\s*[ÉE]ligibilit(?:é|&eacute;|&#233;)\s+PEA\s*<strong>\s*([^<]+?)\s*<\/strong>\s*<\/p>/i)?.[1].toLowerCase();
  if (flag === 'eligible to pea') return 'eligible';
  if (['not eligible to pea', 'non eligible to pea'].includes(flag)) return 'ineligible';
  return 'unknown';
}

async function checkPea(isin, fetcher) {
  const type = isin === sp500Pea ? 'TRACK' : 'STOCK';
  const reference = recentPeaReference(isin);
  const venues = type === 'TRACK' ? ['XPAR'] : [...new Set([knownVenue(isin) ?? 'XPAR', 'XPAR', 'ALXP', 'XMLI'])];
  for (const mic of venues) {
    try {
      const response = await fetcher(origin + type + '/' + isin + '-' + mic + '/fs_tradinginfo_pea_block', {
        redirect: 'error', signal: AbortSignal.timeout(1800),
      });
      if (!response.ok) break;
      const status = readPeaFlag(await response.text());
      if (status !== 'unknown') return { status, source: peaMarketPage(isin, mic), checkedOn: new Date().toISOString().slice(0, 10) };
    } catch { break; }
  }
  return reference ?? { status: 'unknown' };
}

function cachedPea(isin, fetcher) {
  const stored = cache.get(isin);
  if (stored?.until > Date.now()) return stored.result;
  const entry = { until: Infinity, result: checkPea(isin, fetcher) };
  if (cache.size >= 300) cache.delete(cache.keys().next().value);
  cache.set(isin, entry);
  entry.result.then(result => {
    entry.until = Date.now() + (result.status === 'unknown' || result.reference ? 3 : 360) * 60_000;
  });
  return entry.result;
}

export async function peaResults(ids, fetcher = fetch) {
  const instruments = [...new Set(ids.slice(0, maxBatch))].filter(validIsin);
  const results = await Promise.all(instruments.map(async isin => [isin, await cachedPea(isin, fetcher)]));
  return Object.fromEntries(results);
}
