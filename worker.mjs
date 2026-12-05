import { getFeed } from './edgar.mjs';
import { getAmfFeed } from './amf.mjs';
import archive from './archive.mjs';

const page = /* PAGE_HTML */;
const jsonHeaders = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };

export default {
  async fetch(request) {
    const { pathname } = new URL(request.url);
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
    if (pathname === '/api/transactions/us' || pathname === '/api/transactions') {
      const live = await getFeed();
      const result = Array.isArray(live.rows) ? live : { archive: true, rows: archive, stale: true, reason: live.reason };
      return Response.json(result, { headers: jsonHeaders });
    }
    if (pathname === '/api/transactions/fr') {
      return Response.json(await getAmfFeed(), { headers: jsonHeaders });
    }
    if (pathname !== '/') return new Response('Page introuvable', { status: 404 });
    return new Response(request.method === 'HEAD' ? null : page, {
      headers: { 'Content-Type': 'text/html; charset=utf-8', 'X-Content-Type-Options': 'nosniff' },
    });
  },
};
