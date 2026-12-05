import { amount, isLeadershipTrade, normalize } from './analysis.mjs';
import { clusteredPurchases, companyKey } from './history.mjs';
import { validIsin } from './isin.mjs';

const dayMs = 86_400_000;

function isPlanned(row) {
  return row.planned === true || row.equityPlan === true;
}

function inExecutionPeriod(row, start, end) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(row.date ?? '')) return false;
  const date = Date.parse(row.date);
  return date >= start && date <= end;
}

function identifiableBuyer(row) {
  return Boolean(row.owner) && !row.role?.startsWith('Dépôt conjoint');
}

function buyerKey(row) {
  const name = row.market === 'FR' && row.role ? row.owner.split(',')[0] : row.owner;
  return normalize(name.trim().replace(/\s+/g, ' '));
}

function summarizeCandidate(group) {
  const buyers = new Set(group.buys.map(buyerKey)).size;
  const cluster = clusteredPurchases(group.buys);
  const hasSales = group.sales.some(row => !isPlanned(row));
  const level = hasSales ? 'mixed' : cluster >= 2 ? 'priority' : 'watch';
  const values = new Map();
  for (const row of group.buys) {
    values.set(row.currency, (values.get(row.currency) ?? 0) + amount(row));
  }
  const latest = group.buys.reduce((a, b) => a.date >= b.date ? a : b);
  return { ...group, values, buyers, cluster, level, latest };
}

export function marketIdeas(rows, days = 30, now = Date.now()) {
  const end = Date.parse(new Date(now).toISOString().slice(0, 10));
  const start = end - (days - 1) * dayMs;
  const related = rows.filter(row => isLeadershipTrade(row) && inExecutionPeriod(row, start, end));
  const companies = new Set();
  const groups = new Map();
  let buys = 0;
  let sales = 0;
  for (const row of related) {
    if (!row.issuer) continue;
    const key = companyKey(row.market ?? 'US', row.issuer);
    companies.add(key);
    if (row.code === 'P') buys++;
    else sales++;
    if (row.market !== 'FR' || !validIsin(row.isin)) continue;
    const instrument = key + ':' + row.isin;
    if (!groups.has(instrument)) groups.set(instrument, { issuer: row.issuer, market: row.market, isin: row.isin, buys: [], sales: [] });
    const group = groups.get(instrument);
    if (row.code === 'S') group.sales.push(row);
    else if (!isPlanned(row) && identifiableBuyer(row) && (amount(row) ?? 0) > 0) group.buys.push(row);
  }

  const sequence = { priority: 0, watch: 1, mixed: 2 };
  const candidates = [...groups.values()].filter(group => group.buys.length).map(summarizeCandidate);
  candidates.sort((a, b) =>
    sequence[a.level] - sequence[b.level] || b.cluster - a.cluster || b.buyers - a.buyers ||
    b.latest.date.localeCompare(a.latest.date) || b.buys.length - a.buys.length || a.issuer.localeCompare(b.issuer, 'fr'));
  return { buys, sales, companies: companies.size, candidates, start, end };
}
