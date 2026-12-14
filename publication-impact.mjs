const dayInZone = (timestamp, zone) => {
  if (/^\d{4}-\d{2}-\d{2}$/.test(timestamp)) return timestamp;
  const ms = Date.parse(timestamp);
  return Number.isFinite(ms) ? new Intl.DateTimeFormat('sv-SE', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms) : null;
};
const series = bars => [...new Map((bars ?? []).filter(bar => Number.isFinite(bar?.close) && bar.close > 0 && typeof bar.timestamp === 'string').map(bar => [bar.timestamp.slice(0, 10), bar.close])).entries()].sort(([a], [b]) => a.localeCompare(b));
const percent = (start, end) => (end / start - 1) * 100;

export function publicationImpact(filings, stockBars, benchmarkBars, market) {
  const stock = series(stockBars);
  const benchmark = new Map(series(benchmarkBars));
  const zone = market === 'FR' ? 'Europe/Paris' : 'America/New_York';
  const events = new Map();
  for (const row of filings ?? []) {
    if (!['P', 'S'].includes(row.code) || !row.accession || !row.published) continue;
    const day = row.approximateTime ? row.published.slice(0, 10) : dayInZone(row.published, zone);
    if (!day) continue;
    if (events.has(row.accession)) {
      const event = events.get(row.accession);
      event.operations += 1;
      if (event.side !== row.code) event.side = 'mixed';
      if (row.owner && !event.owners.includes(row.owner)) event.owners.push(row.owner);
      continue;
    }
    events.set(row.accession, { accession: row.accession, published: day, executed: row.date || null, side: row.code, operations: 1, owners: row.owner ? [row.owner] : [] });
  }
  return [...events.values()].sort((a, b) => b.published.localeCompare(a.published)).map(event => {
    const baselineIndex = stock.findIndex(([day]) => day > event.published && benchmark.has(day));
    const baseline = baselineIndex >= 0 ? stock[baselineIndex] : null;
    const horizons = {};
    const horizonStatus = {};
    for (const n of [1, 5, 20]) {
      const target = baseline ? stock[baselineIndex + n] : null;
      const reference = baseline && benchmark.get(baseline[0]);
      const targetReference = target && benchmark.get(target[0]);
      horizons[n] = baseline && target && reference && targetReference ? {
        day: target[0], stock: percent(baseline[1], target[1]), benchmark: percent(reference, targetReference),
        excess: percent(baseline[1], target[1]) - percent(reference, targetReference),
      } : null;
      horizonStatus[n] = horizons[n] ? 'available'
        : !baseline && stock.at(-1)?.[0] <= event.published ? 'pending'
          : baseline && !target ? 'pending' : 'missing';
    }
    return { ...event, baseline: baseline?.[0] ?? null, horizons, horizonStatus };
  });
}
