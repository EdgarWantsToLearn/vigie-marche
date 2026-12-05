import { writeFile } from 'node:fs/promises';
import { extractText } from 'unpdf';
import { readTransactions } from './edgar.mjs';
import { readAmfDisclosure } from './amf-disclosure.mjs';

const sec = 'https://www.sec.gov/Archives/';
const amf = 'https://bdif.amf-france.org/back/api/v1/';
const headers = { 'User-Agent': 'Vigie Marche EDGAR research contact support@openai.com' };
const dayMs = 86_400_000;
const today = new Date();
const begin = new Date(today - 90 * dayMs);
const day = date => date.toISOString().slice(0, 10);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

async function download(url) {
  const response = await fetch(url, { headers, signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error('HTTP ' + response.status + ' ' + new URL(url).pathname);
  return response;
}

function daySample(items, getDate, max = 3) {
  const byDay = new Map();
  for (const item of items) {
    const date = getDate(item);
    if (!byDay.has(date)) byDay.set(date, []);
    byDay.get(date).push(item);
  }
  return [...byDay.values()].flatMap(list => Array.from({ length: Math.min(list.length, max) }, (_, index) =>
    list[Math.floor(index * list.length / max)]));
}

async function collect(items, load, label) {
  const rows = [];
  let failures = 0;
  for (let cursor = 0; cursor < items.length; cursor += 4) {
    for (const result of await Promise.allSettled(items.slice(cursor, cursor + 4).map(load))) {
      if (result.status === 'fulfilled') rows.push(...result.value);
      else failures++;
    }
    if (cursor + 4 < items.length) await pause(550);
  }
  console.log(label + ' ' + items.length + ' dépôts, ' + rows.length + ' lignes, ' + failures + ' erreurs');
  return rows;
}

async function edgarSample() {
  const files = new Set();
  for (let time = begin.getTime(); time <= today.getTime(); time += dayMs) {
    const d = new Date(time);
    files.add('edgar/full-index/' + d.getUTCFullYear() + '/QTR' + (Math.floor(d.getUTCMonth() / 3) + 1) + '/master.idx');
  }
  const indexes = await Promise.allSettled([...files].map(async path => (await download(sec + path)).text()));
  const entries = indexes.flatMap(result => result.status === 'fulfilled' ? result.value.split('\n').flatMap(line => {
    const [, , form, date, path] = line.trim().split('|');
    const match = path?.match(/^edgar\/data\/(\d+)\/(\d{10}-\d{2}-\d{6})\.txt$/);
    return form === '4' && date >= day(begin) && match ? [{ date, path, cik: match[1], accession: match[2] }] : [];
  }) : []);
  return collect(daySample(entries, entry => entry.date), async entry => {
    const text = await (await download(sec + entry.path)).text();
    const stamp = text.match(/<ACCEPTANCE-DATETIME>(\d{8})(\d{6})/i);
    let published = entry.date + 'T12:00:00Z';
    if (stamp) {
      const local = stamp[1].slice(0, 4) + '-' + stamp[1].slice(4, 6) + '-' + stamp[1].slice(6, 8) +
        'T' + stamp[2].slice(0, 2) + ':' + stamp[2].slice(2, 4) + ':' + stamp[2].slice(4, 6);
      const zone = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'longOffset' })
        .formatToParts(new Date(local + 'Z')).find(part => part.type === 'timeZoneName').value;
      published = new Date(local + zone.replace('GMT', '')).toISOString();
    }
    const source = sec + 'edgar/data/' + entry.cik + '/' + entry.accession.replaceAll('-', '') + '/' + entry.accession + '-index.htm';
    return readTransactions(text, { accession: entry.accession, published, source }).map(row => ({ ...row, market: 'US', approximateTime: !stamp }));
  }, 'SEC');
}

async function amfSample() {
  const dates = [];
  for (let time = begin.getTime(); time < today.getTime(); time += 5 * dayMs) dates.push(time);
  const items = [];
  for (const from of dates) {
    const query = new URLSearchParams({
      TypesInformation: 'DD', From: '0', Size: '100',
      DateDebut: new Date(from).toISOString(), DateFin: new Date(Math.min(today.getTime(), from + 5 * dayMs - 1)).toISOString(),
    });
    try { items.push(...(await (await download(amf + 'informations?' + query)).json()).result); }
    catch (error) { console.log(error.message); }
  }
  const unique = [...new Map(items.map(item => [item.numero, item])).values() ];
  return collect(daySample(unique, entry => entry.datePublication?.slice(0, 10)), async item => {
    const doc = item.documents.find(document => document.accessible && /\.pdf$/i.test(document.path));
    const published = Date.parse(item.datePublication);
    const issuer = item.societes[0]?.raisonSociale;
    if (!doc || !issuer || !Number.isFinite(published)) return [];
    const bytes = new Uint8Array(await (await download(amf + 'documents/' + doc.path)).arrayBuffer());
    const { text } = await extractText(bytes, { mergePages: true });
    const record = { id: item.numero, accession: item.numero, issuer, market: 'FR', ticker: '', major: false,
      source: 'https://bdif.amf-france.org/fr/details/' + item.numero, published: new Date(published).toISOString(), form: 'AMF' };
    return readAmfDisclosure(text, record);
  }, 'AMF');
}

const [FR, US] = await Promise.all([amfSample(), edgarSample()]);
if (!FR.length || !US.length) throw new Error('Historique initial incomplet.');
await writeFile(new URL('./history-seed.json', import.meta.url), JSON.stringify({ FR, US }) + '\n');
