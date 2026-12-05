const overlap = 15 * 60_000;
const retention = 7 * 86_400_000;

export function discoveryFloor(through, now = Date.now()) {
  const date = Date.parse(through);
  return Number.isFinite(date) ? Math.max(now - retention, date - overlap) : null;
}

export function prepareCollection(entries, previous, state, limit) {
  const known = new Map(state.known ?? []);
  for (const row of previous) {
    if (row.code !== 'notice') known.set(row.accession, row.published);
  }
  const queued = new Map((state.pending ?? []).map(entry => [entry.accession, entry]));
  const firstSeen = new Date().toISOString();
  const incoming = entries.map(entry => ({ ...entry, firstSeen: queued.get(entry.accession)?.firstSeen ?? firstSeen }));
  const queue = [...new Map([...(state.pending ?? []), ...incoming]
    .map(entry => [entry.accession, entry])).values()]
    .sort((a, b) => b.published.localeCompare(a.published))
    .filter(entry => !known.has(entry.accession));
  const recent = Math.ceil(limit / 2);
  const latest = queue.slice(0, recent);
  const oldest = queue.slice(recent).slice(-(limit - recent));
  return { known, queue, batch: [...latest, ...oldest] };
}

export function finishCollection({ known, queue }, accepted, through, gap, now = Date.now()) {
  for (const item of accepted) known.set(item.accession, item.published);
  return {
    known: [...known].filter(([, published]) => Date.parse(published) >= now - retention)
      .sort((a, b) => b[1].localeCompare(a[1])).slice(0, 4000),
    pending: queue.filter(item => !known.has(item.accession)).slice(0, 2000),
    through, gap: Boolean(gap || queue.length > 2000),
  };
}
