const freshFor = 6 * 60 * 60 * 1000;
const usableFor = 14 * 24 * 60 * 60 * 1000;

const valid = (data, symbol) => data?.symbol === symbol && data.source === 'yahoo_finance' &&
  Array.isArray(data.bars) && data.bars.length > 0 && data.bars.length <= 200 &&
  data.bars.every(bar => Number.isFinite(Date.parse(bar?.timestamp)) && Number.isFinite(bar?.close) && bar.close > 0);

export async function marketResponseWithCache(db, cacheKey, symbol, fetchCurrent, now = Date.now(), ctx) {
  if (!db) return fetchCurrent();
  let saved;
  try { saved = await db.prepare('SELECT payload, fetched_at FROM vigie_market_cache WHERE cache_key = ?1').bind(cacheKey).first(); }
  catch { return fetchCurrent(); }
  let cached;
  try { cached = saved?.payload && JSON.parse(saved.payload); } catch { /* Corrupt cache is ignored. */ }
  const age = now - Number(saved?.fetched_at);
  if (valid(cached, symbol) && age >= 0 && age < freshFor) {
    return Response.json({ ...cached, cache_status: 'recent' });
  }
  if (valid(cached, symbol) && age >= 0 && age < usableFor && ctx?.waitUntil) {
    ctx.waitUntil((async () => {
      try {
        const response = await fetchCurrent();
        if (!response.ok) return;
        const data = await response.json();
        if (!valid(data, symbol)) return;
        await db.prepare(`INSERT INTO vigie_market_cache (cache_key, payload, fetched_at) VALUES (?1, ?2, ?3)
          ON CONFLICT(cache_key) DO UPDATE SET payload = excluded.payload, fetched_at = excluded.fetched_at`)
          .bind(cacheKey, JSON.stringify(data), Date.now()).run();
      } catch { /* The saved series remains available. */ }
    })());
    return Response.json({ ...cached, cache_status: 'saved' });
  }
  try {
    const response = await fetchCurrent();
    if (response.ok) {
      const data = await response.clone().json();
      if (valid(data, symbol)) {
        try { await db.prepare(`INSERT INTO vigie_market_cache (cache_key, payload, fetched_at) VALUES (?1, ?2, ?3)
          ON CONFLICT(cache_key) DO UPDATE SET payload = excluded.payload, fetched_at = excluded.fetched_at`)
          .bind(cacheKey, JSON.stringify(data), now).run(); } catch { /* Live data remains usable. */ }
      }
      return response;
    }
    if (valid(cached, symbol) && age >= 0 && age < usableFor) return Response.json({ ...cached, cache_status: 'saved' });
    return response;
  } catch (error) {
    if (valid(cached, symbol) && age >= 0 && age < usableFor) return Response.json({ ...cached, cache_status: 'saved' });
    throw error;
  }
}
