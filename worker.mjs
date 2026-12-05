import { getFeed } from './edgar.mjs';
import { getAmfFeed } from './amf.mjs';
import archive from './archive.mjs';
import { readHistory, saveDisclosures } from './history-store.mjs';

const page = /* PAGE_HTML */;
const jsonHeaders = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };

async function archiveLatest(db) {
  const feeds = await Promise.allSettled([['FR', getAmfFeed], ['US', getFeed]].map(async ([market, load]) => {
    const data = await load();
    if (!Array.isArray(data.rows) || data.stale) throw new Error('Flux indisponible');
    await saveDisclosures(db, market, data.rows);
    return { market, rows: data.rows.length };
  }));
  return {
    sources: feeds.map((result, index) => result.status === 'fulfilled'
      ? result.value : { market: index === 0 ? 'FR' : 'US', error: result.reason.message }),
    stored: Boolean(db),
  };
}

export default {
  async fetch(request, env = {}) {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/refresh' && request.method === 'POST') {
      const result = await archiveLatest(env.DB);
      return Response.json(result, { headers: jsonHeaders, status: result.sources.some(source => !source.error) ? 200 : 503 });
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
    if (pathname === '/api/transactions/us' || pathname === '/api/transactions') {
      const live = await getFeed();
      await saveDisclosures(env.DB, 'US', live.rows).catch(error => console.error('Historique SEC', error.message));
      const result = Array.isArray(live.rows) ? live : { archive: true, rows: archive, stale: true, reason: live.reason };
      return Response.json(result, { headers: jsonHeaders });
    }
    if (pathname === '/api/transactions/fr') {
      const live = await getAmfFeed();
      await saveDisclosures(env.DB, 'FR', live.rows).catch(error => console.error('Historique AMF', error.message));
      return Response.json(live, { headers: jsonHeaders });
    }
    if (pathname === '/api/history/fr' || pathname === '/api/history/us') {
      const market = pathname.slice(-2).toUpperCase();
      return Response.json(await readHistory(env.DB, market), { headers: jsonHeaders });
    }
    if (pathname !== '/') return new Response('Page introuvable', { status: 404 });
    return new Response(request.method === 'HEAD' ? null : page, {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff' },
    });
  },
};
