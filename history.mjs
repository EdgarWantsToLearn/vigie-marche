import { amount, isLeadershipTrade, normalize } from './analysis.mjs';

const dayMs = 86_400_000;
export const historyPeriods = [7, 30, 90];
export const companyKey = (market, issuer) => market + ':' + normalize((issuer ?? '').trim().replace(/\s+/g, ' '));

export function disclosureGroups(rows) {
  const groups = new Map();
  for (const row of rows) {
    if (!groups.has(row.accession)) groups.set(row.accession, []);
    groups.get(row.accession).push(row);
  }
  return groups;
}

export function mergeDisclosures(...lots) {
  const merged = new Map();
  for (const rows of lots) {
    for (const [accession, disclosure] of disclosureGroups(rows)) {
      const current = merged.get(accession);
      if (current && current[0].code !== 'notice' && disclosure[0].code === 'notice') continue;
      const verifiedRows = new Map(current?.filter(row => row.isin).map(row => [row.id, row]));
      merged.set(accession, verifiedRows.size ? disclosure.map(row => {
        const verified = verifiedRows.get(row.id);
        const fields = ['issuer', 'date', 'security', 'code', 'price', 'shares'];
        return verified && !Object.hasOwn(row, 'isin') && fields.every(field => row[field] === verified[field])
          ? { ...row, isin: verified.isin } : row;
      }) : disclosure);
    }
  }
  return [...merged.values()].flat().sort((a, b) => Date.parse(b.published) - Date.parse(a.published));
}

const exactOperation = row => JSON.stringify([companyKey(row.market ?? 'US', row.issuer), normalize(row.owner ?? ''),
  row.date, row.code, row.shares, row.price, row.currency, normalize(row.security ?? '')]);

export function withoutReplacedDuplicates(rows) {
  if (!rows.some(row => row.correction || row.form === '4/A')) return rows;
  const counts = new Map();
  for (const row of rows) {
    if (!row.date || !row.owner || row.shares == null || row.price == null) continue;
    const key = exactOperation(row);
    if (!counts.has(key)) counts.set(key, new Map());
    const disclosures = counts.get(key);
    const group = disclosures.get(row.accession);
    if (group) group.rows++;
    else disclosures.set(row.accession, { row, rows: 1 });
  }
  const remove = new Set();
  for (const [key, disclosures] of counts) {
    if (disclosures.size < 2) continue;
    const revisions = [...disclosures.values()].filter(item => item.row.correction || item.row.form === '4/A');
    const originals = [...disclosures.values()].filter(item => !item.row.correction && item.row.form !== '4/A');
    if (!revisions.length || originals.length !== 1) continue;
    const [original] = originals;
    const latest = revisions.sort((a, b) => Date.parse(b.row.published) - Date.parse(a.row.published))[0];
    if (original.rows !== latest.rows || Date.parse(latest.row.published) <= Date.parse(original.row.published)) continue;
    remove.add(JSON.stringify([key, original.row.accession]));
    for (const prior of revisions.slice(1)) {
      if (prior.rows === latest.rows && Date.parse(prior.row.published) < Date.parse(latest.row.published)) {
        remove.add(JSON.stringify([key, prior.row.accession]));
      }
    }
  }
  if (!remove.size) return rows;
  return rows.filter(row => !remove.has(JSON.stringify([exactOperation(row), row.accession])));
}

export function publishedWithin(rows, days, now = Date.now()) {
  const cutoff = now - days * dayMs;
  return rows.filter(row => Date.parse(row.published) >= cutoff);
}

export function companyTrades(rows, market, issuer) {
  const key = companyKey(market, issuer);
  return rows.filter(row => companyKey(row.market ?? 'US', row.issuer) === key);
}

export function matchingAlerts(watches, rows) {
  const byCompany = new Map(watches.map(watch => [companyKey(watch.market, watch.issuer), watch]));
  return rows.flatMap(row => {
    const watch = byCompany.get(companyKey(row.market ?? 'US', row.issuer));
    if (!watch || !isLeadershipTrade(row) || Date.parse(row.published) <= watch.since) return [];
    if (watch.side !== 'all' && watch.side !== row.code) return [];
    if (watch.minimum > 0 && (watch.currency !== row.currency || (amount(row) ?? -1) < watch.minimum)) return [];
    return [{ row, unread: !(watch.seenIds ?? []).includes(row.id) }];
  });
}

export function clusteredPurchases(rows) {
  const eligible = rows
    .filter(row => isLeadershipTrade(row) && row.code === 'P' && /^\d{4}-\d{2}-\d{2}$/.test(row.date))
    .map(row => ({ time: Date.parse(row.date), owner: normalize(row.owner.split(',')[0].trim()) }))
    .sort((a, b) => a.time - b.time);
  let max = 0;
  for (let index = 0; index < eligible.length; index++) {
    const end = eligible[index].time + 7 * dayMs;
    const people = new Set();
    for (let cursor = index; cursor < eligible.length && eligible[cursor].time < end; cursor++) people.add(eligible[cursor].owner);
    max = Math.max(max, people.size);
  }
  return max;
}
