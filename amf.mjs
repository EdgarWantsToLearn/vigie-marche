import { blocks, decode, field } from './edgar.mjs';
import { readAmfDisclosure } from './amf-disclosure.mjs';
import { disclosureGroups } from './history.mjs';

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
  return [...entries.values()].sort((a, b) => b.published.localeCompare(a.published)).slice(0, 20);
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

export async function getAmfFeed(fetcher = fetch, previous = []) {
  if (lastAmf && Date.now() - Date.parse(lastAmf.checkedAt) < 30_000) return lastAmf;
  for (const [accession, disclosure] of disclosureGroups(previous)) {
    if (disclosure[0].code !== 'notice' && disclosure.every(row => Object.hasOwn(row, 'isin'))) {
      amfDisclosures.set(accession, disclosure);
    }
  }
  try {
    const response = await fetcher(amfRss, {
      headers: { Accept: 'application/rss+xml, application/xml, text/xml' },
      signal: AbortSignal.timeout(6500),
    });
    if (!response.ok) throw new Error('BDIF HTTP ' + response.status);
    const filings = readAmfEntries(await response.text());
    try { await enrichAmf(filings, fetcher); } catch { /* The notice remains available even when its PDF cannot be read. */ }
    const rows = filings.flatMap(row => {
      const operations = amfDisclosures.get(row.id);
      return operations?.length ? operations : [row];
    });
    lastAmf = { rows, incompleteDetails: rows.some(row => row.code === 'notice'), checkedAt: new Date().toISOString() };
    return lastAmf;
  } catch (error) {
    return { ...(lastAmf ?? {}), stale: true, reason: error.message };
  }
}
