import { blocks, decode, field } from './edgar.mjs';

const amfOrigin = 'https://bdif.amf-france.org';
const amfRss = amfOrigin + '/back/api/v1/rss?lang=fr&typesInfo=DD';
let lastAmf;
let pendingAmf;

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

export async function getAmfFeed(fetcher = fetch) {
  if (lastAmf && Date.now() - Date.parse(lastAmf.checkedAt) < 30_000) return lastAmf;
  pendingAmf ??= (async () => {
    const response = await fetcher(amfRss, {
      headers: { Accept: 'application/rss+xml, application/xml, text/xml' },
      signal: AbortSignal.timeout(6500),
    });
    if (!response.ok) throw new Error('BDIF HTTP ' + response.status);
    const rows = readAmfEntries(await response.text());
    lastAmf = { rows, checkedAt: new Date().toISOString() };
    return lastAmf;
  })().finally(() => { pendingAmf = undefined; });
  try {
    return await pendingAmf;
  } catch {
    return { ...(lastAmf ?? {}), stale: true };
  }
}
