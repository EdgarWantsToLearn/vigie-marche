import { blocks, decode, field } from './edgar.mjs';
import { readAmfDisclosure } from './amf-disclosure.mjs';
import { disclosureGroups } from './history.mjs';
import { discoveryFloor, finishCollection, prepareCollection } from './collection.mjs';

const amfOrigin = 'https://bdif.amf-france.org';
const amfRss = amfOrigin + '/back/api/v1/rss?lang=fr&typesInfo=DD';
let lastAmf;
const amfDisclosures = new Map();

export function readAmfEntries(xml) {
  if (!/<rss[\s>]/i.test(xml)) throw new Error('Format du flux BDIF inattendu.');
  const items = blocks(xml, 'item');
  const entries = new Map();
  for (const item of items) {
    const url = decode(field(item, 'link'));
    const reference = url.match(/^https:\/\/bdif\.amf-france\.org\/fr\/details\/(\d{4}DD\d+)(?:\?[^#]*)?$/)?.[1];
    const published = Date.parse(field(item, 'dc:date').trim() || field(item, 'pubDate').trim());
    const name = field(item, 'title').trim();
    const issuer = name.startsWith('<![CDATA[') ? name.slice(9, -3).trim() : decode(name);
    if (!reference || !Number.isFinite(published) || !issuer) continue;
    entries.set(reference, {
      id: reference, accession: reference, market: 'FR', issuer, ticker: '',
      source: amfOrigin + '/fr/details/' + reference, published: new Date(published).toISOString(),
      form: 'AMF', code: 'notice', owner: '', role: '', major: false, shares: null, price: null, date: null,
    });
  }
  if (items.length && !entries.size) throw new Error('Déclarations BDIF non reconnues.');
  return [...entries.values()].sort((a, b) => b.published.localeCompare(a.published));
}

async function historicalNotices(fetcher, from, until) {
  const notices = [];
  let gap = false;
  for (let page = 0; page < 8; page++) {
    try {
      const query = new URLSearchParams({ TypesInformation: 'DD', From: String(page * 100), Size: '100',
        DateDebut: new Date(from).toISOString(), DateFin: new Date(until).toISOString(),
      });
      const response = await fetcher(amfOrigin + '/back/api/v1/informations?' + query, {
        headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(4500),
      });
      if (!response.ok) throw new Error('Historique AMF HTTP ' + response.status);
      const { result } = await response.json();
      for (const item of result) {
        const accession = item.numero;
        const issuer = item.societes?.[0]?.raisonSociale;
        const date = Date.parse(item.datePublication);
        if (!/^\d{4}DD\d+$/.test(accession) || !issuer || !Number.isFinite(date)) continue;
        notices.push({ id: accession, accession, market: 'FR', issuer, ticker: '',
          source: amfOrigin + '/fr/details/' + accession, published: new Date(date).toISOString(),
          form: 'AMF', code: 'notice', owner: '', role: '', major: false, shares: null, price: null, date: null });
      }
      if (result.length < 100) break;
      gap = page === 7;
    } catch (error) {
      console.warn('Rattrapage AMF', error.message);
      gap = true;
      break;
    }
  }
  return { notices, gap };
}

async function enrichAmf(rows, fetcher) {
  const missing = rows.filter(row => !amfDisclosures.has(row.id));
  if (missing.length) {
    const { extractText } = await import('unpdf');
    const query = new URLSearchParams({ TypesInformation: 'DD', From: '0', Size: String(missing.length) });
    for (const row of missing) query.append('Numeros', row.id);
    const response = await fetcher(amfOrigin + '/back/api/v1/informations?' + query, {
      headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(4500),
    });
    if (!response.ok) throw new Error('Détails AMF HTTP ' + response.status);
    const data = await response.json();
    const details = new Map(data.result.map(item => [item.numero, item.documents.find(document => document.accessible)]));
    for (let cursor = 0; cursor < missing.length; cursor += 5) {
      await Promise.allSettled(missing.slice(cursor, cursor + 5).map(async row => {
        const path = details.get(row.id)?.path;
        if (!path || !/^\d{4}\/\d{4}DD\d+\/[A-F0-9]+\.pdf$/i.test(path)) return;
        const document = await fetcher(amfOrigin + '/back/api/v1/documents/' + path, { signal: AbortSignal.timeout(3500) });
        if (!document.ok) return;
        const bytes = await document.arrayBuffer();
        if (bytes.byteLength > 4_000_000) return;
        const { text } = await extractText(new Uint8Array(bytes), { mergePages: true });
        amfDisclosures.set(row.id, readAmfDisclosure(text, row));
        if (amfDisclosures.size > 200) amfDisclosures.delete(amfDisclosures.keys().next().value);
      }));
    }
  }
}

export async function getAmfFeed(fetcher = fetch, previous = [], state) {
  if (!state && lastAmf && Date.now() - Date.parse(lastAmf.checkedAt) < 30_000) return lastAmf;
  state ??= lastAmf ?? {};
  for (const [accession, disclosure] of disclosureGroups(previous)) {
    if (disclosure[0].code !== 'notice' && disclosure.every(row => Object.hasOwn(row, 'isin'))) {
      amfDisclosures.set(accession, disclosure);
    }
  }
  try {
    const start = Date.now();
    const response = await fetcher(amfRss, {
      headers: { Accept: 'application/rss+xml, application/xml, text/xml' },
      signal: AbortSignal.timeout(6500),
    });
    if (!response.ok) throw new Error('BDIF HTTP ' + response.status);
    const current = readAmfEntries(await response.text());
    const oldest = Date.parse(current.at(-1)?.published);
    const floor = discoveryFloor(state.through, start);
    const history = floor != null && Number.isFinite(oldest) && floor < oldest
      ? await historicalNotices(fetcher, floor, oldest) : { notices: [], gap: false };
    const filings = [...history.notices, ...current.filter(row => floor == null || Date.parse(row.published) >= floor)];
    const collection = prepareCollection(filings, previous.filter(row => Object.hasOwn(row, 'isin')), state, 20);
    try { await enrichAmf(collection.batch, fetcher); } catch (error) { console.warn('Détail AMF', error.message); }
    const accepted = [];
    const rows = collection.batch.flatMap(row => {
      const operations = amfDisclosures.get(row.id);
      if (operations?.length) accepted.push(row);
      return operations?.length ? operations.map(item => ({ ...item, firstSeen: row.firstSeen })) : [row];
    });
    lastAmf = { rows, incompleteDetails: rows.some(row => row.code === 'notice'), checkedAt: new Date().toISOString(),
      ...finishCollection(collection, accepted, history.gap ? state.through : new Date(start).toISOString(), history.gap, start) };
    return lastAmf;
  } catch (error) {
    return { ...(lastAmf ?? {}), stale: true, reason: error.message };
  }
}
