import { validIsin } from './isin.mjs';
import { knownVenue, peaBatchSize, peaIssuerPage, peaMarketPage, peaReferenceMaxAge, recentPeaReference, sp500Pea } from './pea-reference.mjs';

const factsheet = 'https://live.euronext.com/fr/ajax/getFactsheetInfoBlock/';
const freshFor = 6 * 60 * 60_000;
const lookupTimeout = 5_000;
const requestTimeout = 1_800;

function normalizedText(html) {
  return html.replace(/<[^>]*>/g, ' ')
    .replace(/&(?:nbsp|#160|#xa0);/gi, ' ')
    .replace(/&(?:eacute|#233|#xe9|egrave|#232|#xe8);/gi, 'e')
    .normalize('NFD').replace(/\p{Diacritic}/gu, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

const flagLabel = /^(?:eligibilite (?:au )?pea|eligibility pea|pea eligibility)$/;
const positiveFlag = /^(?:eligible (?:to|au) pea|yes|oui|eligible)$/;
const negativeFlag = /^(?:(?:not|non) eligible(?: (?:to|au) pea)?|no|non)$/;

function statusOf(text) {
  if (positiveFlag.test(text)) return 'eligible';
  if (negativeFlag.test(text)) return 'ineligible';
  return 'unknown';
}

function rowsOf(html) {
  return [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map(([, row]) =>
    [...row.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(([, cell]) => normalizedText(cell)));
}

export function readPeaFlag(html) {
  for (const [, paragraph] of html.matchAll(/<p\b[^>]*>([^]*?)<\/p>/gi)) {
    const [, label, flag] = paragraph.match(/^(.*?)<strong\b[^>]*>([^]*?)<\/strong>\s*$/is) ?? [];
    if (label && flagLabel.test(normalizedText(label))) return statusOf(normalizedText(flag));
  }
  const row = rowsOf(html).find(([label]) => flagLabel.test(label));
  return statusOf(row?.[1]);
}

function readIssuerFlag(html, isin) {
  for (const [, table] of html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)) {
    const rows = rowsOf(table);
    const matchesIsin = rows.some(([label, value]) => /^(?:code isii?n|isii?n(?: code)?)$/.test(label) && value === isin.toLowerCase());
    if (matchesIsin) {
      const row = rows.find(([label]) => flagLabel.test(label));
      const status = statusOf(row?.[1]);
      if (status !== 'unknown') return status;
    }
  }
  return 'unknown';
}

function officialSources(isin) {
  const isFund = isin === sp500Pea;
  const venues = isFund ? ['XPAR'] : [...new Set([knownVenue(isin) ?? 'XPAR', 'XPAR', 'ALXP', 'XMLI'])];
  const issuer = peaIssuerPage(isin);
  const euronext = venues.map(venue => ({
    provider: 'Euronext', venue, source: peaMarketPage(isin, venue), read: readPeaFlag,
    url: factsheet + (isFund ? 'TRACK' : 'STOCK') + '/' + isin + '-' + venue + '/fs_tradinginfo_pea_block',
  }));
  return issuer ? [{ ...issuer, url: issuer.source, read: html => readIssuerFlag(html, isin) }, ...euronext] : euronext;
}

function samePage(actual, expected) {
  if (!actual) return true;
  const a = new URL(actual);
  const b = new URL(expected);
  return a.origin === b.origin && a.pathname.replace(/\/$/, '') === b.pathname;
}

async function lookup({ url, read, venue, source }, fetcher, timeout) {
  const headers = { Accept: 'text/html, application/xhtml+xml' };
  if (venue) Object.assign(headers, { 'X-Requested-With': 'XMLHttpRequest', Referer: source });
  const signal = AbortSignal.timeout(timeout);
  try {
    const response = await fetcher(url, { signal, headers });
    if (!response.ok) return 'http-' + response.status;
    if (!samePage(response.url, url)) return 'unexpected-page';
    const html = (await response.text()).replace(/<!--[^]*?-->|<(script|style)\b[^>]*>[^]*?<\/\1>/gi, '');
    const status = read(html);
    return status === 'unknown' ? 'flag-missing' : status;
  } catch {
    return signal.aborted ? 'timeout' : 'fetch-error';
  }
}

async function checkPea(isin, fetcher, { ctx, origin }) {
  const edge = origin && globalThis.caches?.default;
  const key = edge && new Request(new URL('/api/pea/cache-v1/' + isin, origin));
  let saved;
  try {
    const response = edge && await edge.match(key);
    saved = response && await response.json();
  } catch { /* Continue with the official sources. */ }
  if (saved?.verifiedAt + freshFor > Date.now()) return { ...saved, verification: 'cache' };

  const attempts = [];
  const deadline = Date.now() + lookupTimeout;
  for (const candidate of officialSources(isin)) {
    const timeout = Math.min(requestTimeout, deadline - Date.now());
    if (timeout <= 0) break;
    const { provider, source, venue } = candidate;
    const outcome = await lookup(candidate, fetcher, timeout);
    attempts.push({ provider, ...(venue && { venue }), outcome });
    if (outcome !== 'eligible' && outcome !== 'ineligible') continue;

    const verifiedAt = Date.now();
    const result = {
      status: outcome, provider, source, verification: 'live', verifiedAt,
      checkedOn: new Date(verifiedAt).toISOString().slice(0, 10), expiresAt: verifiedAt + peaReferenceMaxAge, attempts,
    };
    if (edge) {
      const persist = edge.put(key, Response.json(result, {
        headers: { 'Cache-Control': 'public, max-age=' + peaReferenceMaxAge / 1000 },
      })).catch(() => {});
      if (ctx?.waitUntil) ctx.waitUntil(persist);
      else await persist;
    }
    return result;
  }

  if (saved?.expiresAt > Date.now()) return { ...saved, verification: 'last-verified', reference: true, attempts };
  const reference = recentPeaReference(isin);
  return reference ? { ...reference, attempts } : { status: 'unknown', attempts };
}

export async function peaResults(ids, fetcher = fetch, options = {}) {
  const instruments = [...new Set(ids.filter(validIsin))].slice(0, peaBatchSize);
  const results = await Promise.all(instruments.map(async isin => [isin, await checkPea(isin, fetcher, options)]));
  return Object.fromEntries(results);
}
