export const isLeadershipTrade = row => row.leadership && row.isShare && ['P', 'S'].includes(row.code);
export const normalize = text => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

export function amount(row) {
  if (!row.currency || !['P', 'S', 'subscription'].includes(row.code)) return null;
  if (!Number.isFinite(row.shares) || !Number.isFinite(row.price)) return null;
  return row.shares * row.price;
}

export function rankParticipants(rows, metric) {
  const groups = new Map();
  for (const row of rows) {
    if (!isLeadershipTrade(row) || !row.owner || !row.issuer) continue;
    const total = amount(row);
    if (metric === 'value' && total === null) continue;
    const owner = (row.market === 'FR' && row.role ? row.owner.split(',')[0] : row.owner).trim();
    const currency = metric === 'value' ? row.currency : '';
    const key = JSON.stringify([row.code, currency, normalize(owner), normalize(row.issuer.trim())]);
    if (!groups.has(key)) {
      groups.set(key, { owner, issuer: row.issuer, side: row.code, currency, operations: 0, plans: 0, amounts: new Map() });
    }
    const item = groups.get(key);
    item.operations++;
    if (row.planned || row.equityPlan) item.plans++;
    if (total !== null) item.amounts.set(row.currency, (item.amounts.get(row.currency) ?? 0) + total);
  }
  const scores = [...groups.values()].map(item => ({
    ...item, value: metric === 'value' ? item.amounts.get(item.currency) : item.operations,
  }));
  return scores.sort((a, b) => b.value - a.value || b.operations - a.operations || a.owner.localeCompare(b.owner, 'fr'));
}
