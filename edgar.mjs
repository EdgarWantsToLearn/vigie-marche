import { disclosureGroups } from './history.mjs';
import { discoveryFloor, finishCollection, prepareCollection } from './collection.mjs';

const origin = 'https://www.sec.gov';
const feedUrl = origin + '/cgi-bin/browse-edgar?action=getcurrent&type=4&owner=only&count=100&output=atom&start=';
const cacheDuration = 30_000;
let lastResult;
const documents = new Map();

export const field = (xml, tag) => xml.match(new RegExp('<' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + tag + '>', 'i'))?.[1] ?? '';
export const blocks = (xml, tag) => [...xml.matchAll(new RegExp('<' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + tag + '>', 'gi'))].map(match => match[1]);
const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export const decode = value => value.trim().replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (match, entity) => {
  if (entity[0] !== '#') return entities[entity.toLowerCase()] ?? match;
  const hex = entity[1].toLowerCase() === 'x';
  const point = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
  return point <= 0x10ffff ? String.fromCodePoint(point) : match;
});
const value = (xml, tag) => decode(field(field(xml, tag), 'value'));
const integer = (xml, tag) => /^(1|true)$/i.test(field(xml, tag).trim());
const numeric = item => item && Number.isFinite(Number(item)) ? Number(item) : null;

export function readEntries(xml) {
  if (!/<feed[\s>]/i.test(xml)) throw new Error('Format du flux EDGAR inattendu.');
  const entries = new Map();
  for (const entry of blocks(xml, 'entry')) {
    const url = decode(entry.match(/<link\b[^>]*\bhref=["']([^"']+)["']/i)?.[1] ?? '');
    const path = url.match(/^(?:https:\/\/www\.sec\.gov)?(\/Archives\/edgar\/data\/\d+\/\d{18}\/(\d{10}-\d{2}-\d{6})-index\.html?)$/i);
    const published = field(entry, 'updated').trim();
    if (!path || !Number.isFinite(Date.parse(published))) continue;
    entries.set(path[2], { accession: path[2], source: origin + path[1], published: new Date(published).toISOString() });
  }
  if (blocks(xml, 'entry').length && !entries.size) throw new Error('Liens de dépôts EDGAR non reconnus.');
  return [...entries.values()];
}

export function readTransactions(submission, entry) {
  const xml = field(submission, 'ownershipDocument');
  if (!xml) throw new Error('Document de propriété SEC introuvable.');
  const issuer = field(xml, 'issuer');
  const cik = decode(field(issuer, 'issuerCik'));
  const issuerCik = /^\d{1,10}$/.test(cik) ? cik.padStart(10, '0') : null;
  const owners = blocks(xml, 'reportingOwner');
  const names = owners.map(owner => decode(field(owner, 'rptOwnerName'))).filter(Boolean);
  const major = owners.some(owner => integer(owner, 'isTenPercentOwner') || /\b10\s*%\s*owner/i.test(field(owner, 'otherText')));
  const roles = [
    major && 'Grand actionnaire',
    owners.some(owner => integer(owner, 'isOfficer')) && 'Dirigeant',
    owners.some(owner => integer(owner, 'isDirector')) && 'Administrateur',
  ].filter(Boolean);
  const leadership = owners.length > 0 && owners.every(owner => integer(owner, 'isOfficer') || integer(owner, 'isDirector'));
  const officerTitle = owners.length === 1 ? decode(field(owners[0], 'officerTitle')) : '';
  const planned = integer(xml, 'aff10b5One');
  const form = decode(field(xml, 'documentType')) || '4';
  const originalFiled = decode(field(xml, 'dateOfOriginalSubmission'));
  return blocks(xml, 'nonDerivativeTransaction').flatMap((trade, index) => {
    const code = decode(field(trade, 'transactionCode'));
    const date = value(trade, 'transactionDate');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return [];
    const security = value(trade, 'securityTitle');
    const isShare = /\b(?:shares?|stocks?|actions?)\b/i.test(security) && !/\b(?:rights?|options?|warrants?|units?|convertible)\b/i.test(security);
    return [{
      ...entry, id: entry.accession + ':' + index, form, code, date, correction: form === '4/A',
      originalFiled: /^\d{4}-\d{2}-\d{2}$/.test(originalFiled) ? originalFiled : null,
      ticker: decode(field(issuer, 'issuerTradingSymbol')),
      issuerCik,
      issuer: decode(field(issuer, 'issuerName')),
      owner: names.join(' / ') || 'Déclarant non renseigné',
      role: (owners.length > 1 ? ['Dépôt conjoint', ...roles] : roles).join(' · ') || 'Autre déclarant',
      major, security, leadership, officerTitle, planned, isShare, currency: 'USD',
      shares: numeric(value(trade, 'transactionShares')),
      price: numeric(value(trade, 'transactionPricePerShare')),
    }];
  });
}

async function edgarText(url, fetcher) {
  const result = await fetcher(url, {
    headers: { 'User-Agent': 'Vigie Marche EDGAR research contact support@openai.com', Accept: '*/*' },
    signal: AbortSignal.timeout(6500),
  });
  if (!result.ok) throw new Error('EDGAR HTTP ' + result.status);
  return result.text();
}

async function getDocument(entry, fetcher) {
  if (documents.has(entry.accession)) return documents.get(entry.accession);
  const url = entry.source.replace(/-index\.html?$/i, '.txt');
  const rows = readTransactions(await edgarText(url, fetcher), entry);
  documents.set(entry.accession, rows);
  if (documents.size > 200) documents.delete(documents.keys().next().value);
  return rows;
}

async function refresh(fetcher, previous, state) {
  const start = Date.now();
  const floor = discoveryFloor(state.through, start);
  const entries = [];
  let gap = false;
  for (let page = 0; page < 8; page++) {
    try {
      const body = await edgarText(feedUrl + page * 100, fetcher);
      const current = readEntries(body);
      entries.push(...current.filter(entry => floor == null || Date.parse(entry.published) >= floor));
      if (floor == null || blocks(body, 'entry').length < 100 || current.some(entry => Date.parse(entry.published) < floor)) break;
      gap = page === 7;
    } catch (error) {
      if (page === 0) throw error;
      gap = true;
      break;
    }
  }
  const collection = prepareCollection(entries, previous, state, 24);
  const rows = [];
  const accepted = [];
  let failures = 0;
  for (let cursor = 0; cursor < collection.batch.length; cursor += 4) {
    const batch = collection.batch.slice(cursor, cursor + 4);
    const results = await Promise.allSettled(batch.map(entry => getDocument(entry, fetcher)));
    for (const [index, result] of results.entries()) {
      if (result.status === 'fulfilled') {
        rows.push(...result.value.map(row => ({ ...row, firstSeen: batch[index].firstSeen })));
        accepted.push(batch[index]);
      }
      else failures++;
    }
    if (cursor + 4 < collection.batch.length) await new Promise(resolve => setTimeout(resolve, 480));
  }
  rows.sort((a, b) => b.published.localeCompare(a.published) || b.date.localeCompare(a.date));
  return { rows, filings: accepted.length, failures, checkedAt: new Date().toISOString(),
    ...finishCollection(collection, accepted, gap ? state.through : new Date(start).toISOString(), gap, start) };
}

export async function getFeed(fetcher = fetch, previous = [], state) {
  if (!state && lastResult && Date.now() - Date.parse(lastResult.checkedAt) < cacheDuration) return lastResult;
  for (const [accession, disclosure] of disclosureGroups(previous)) {
    if (!documents.has(accession)) documents.set(accession, disclosure);
  }
  try {
    lastResult = await refresh(fetcher, previous, state ?? lastResult ?? {});
    return lastResult;
  } catch (error) {
    return { ...(lastResult ?? {}), stale: true, reason: error.message };
  }
}
