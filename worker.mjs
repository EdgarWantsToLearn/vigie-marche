import { readHistory } from './history-store.mjs';
import { collectMarket, readMarket } from './feed-store.mjs';
import { peaResults } from './pea.mjs';
import { getFunds } from './funds.mjs';

const page = /* PAGE_HTML */;
const assets = /* PAGE_ASSETS */;
const jsonHeaders = { 'Cache-Control': 'private, no-cache', 'X-Content-Type-Options': 'nosniff' };
const markets = ['FR', 'US'];

async function archiveLatest(db) {
  const feeds = await Promise.allSettled(markets.map(market => collectMarket(db, market)));
  return {
    sources: feeds.map((result, index) => result.status === 'fulfilled'
      ? result.value : { market: markets[index], error: 'Historique indisponible' }),
    stored: Boolean(db),
  };
}

async function json(request, data) {
  const { checkedAt, ...content } = data;
  const body = JSON.stringify(data);
  const comparable = checkedAt ? JSON.stringify(content) : body;
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(comparable)));
  const tag = 'W/"' + Array.from(digest.subarray(0, 12), byte => byte.toString(16).padStart(2, '0')).join('') + '"';
  const headers = { ...jsonHeaders, ETag: tag };
  if (checkedAt) headers['X-Vigie-Checked-At'] = checkedAt;
  if (request.headers.get('If-None-Match') === tag) return new Response(null, { status: 304, headers });
  return new Response(request.method === 'HEAD' ? null : body, { headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' } });
}

export default {
  async fetch(request, env = {}, ctx) {
    const { pathname, searchParams } = new URL(request.url);
    if (pathname === '/api/refresh' && request.method === 'POST') {
      const result = await archiveLatest(env.DB);
      return Response.json(result, { headers: { ...jsonHeaders, 'Cache-Control': 'no-store' }, status: result.sources.some(source => !source.error) ? 200 : 503 });
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
    if (pathname === '/api/pea') {
      return json(request, { instruments: await peaResults(searchParams.getAll('isin'), fetch, { ctx, origin: new URL(request.url).origin }) });
    }
    if (pathname === '/api/funds') {
      return json(request, await getFunds());
    }
    const market = pathname.endsWith('/fr') ? 'FR' : 'US';
    if (['/api/transactions/fr', '/api/transactions/us', '/api/transactions'].includes(pathname)) {
      return json(request, await readMarket(env.DB, market, ctx, request));
    }
    if (pathname === '/api/history/fr' || pathname === '/api/history/us') {
      return json(request, await readHistory(env.DB, market));
    }
    if (Object.hasOwn(assets, pathname)) {
      const { content, type } = assets[pathname];
      return new Response(request.method === 'HEAD' ? null : content, {
        headers: { 'Content-Type': type, 'Cache-Control': 'private, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' },
      });
    }
    if (pathname !== '/') return new Response('Page introuvable', { status: 404 });
    return new Response(request.method === 'HEAD' ? null : page, {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'private, no-cache', 'X-Content-Type-Options': 'nosniff' },
    });
  },
};
