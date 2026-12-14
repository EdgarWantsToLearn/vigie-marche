import { instrumentCatalog } from './instrument-identity.mjs';
import { companyMarketResponse } from './quote-bridge.mjs';

const tools = new Set(['history', 'price', 'screener', 'compare', 'backtest', 'options', 'execution', 'anomalies', 'report']);
const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const error = (status, code) => Response.json({ error: { code } }, { status, headers });

export async function financeResponse(request, port, fetcher = fetch) {
  const url = new URL(request.url);
  if (url.pathname === '/api/company-market') return companyMarketResponse(request, port, fetcher);
  if (url.pathname === '/api/tools/catalog') {
    return request.method === 'GET' ? Response.json({ instruments: instrumentCatalog() }, { headers })
      : error(405, 'method_not_allowed');
  }
  const name = url.pathname.startsWith('/api/tools/') ? url.pathname.slice(11) : null;
  const portfolio = url.pathname === '/api/portfolio/valuation';
  if (!portfolio && !tools.has(name)) return null;
  if (request.method !== (portfolio ? 'POST' : 'GET')) return error(405, 'method_not_allowed');
  if (url.search.length > 1000 || (portfolio && url.search)) return error(400, 'invalid_query');
  let body;
  if (portfolio) {
    const origin = request.headers.get('Origin');
    if (origin && origin !== url.origin) return error(403, 'invalid_origin');
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') ?? '')) return error(415, 'json_required');
    const reader = request.body?.getReader();
    if (!reader) return error(400, 'body_required');
    const chunks = [];
    let size = 0;
    for (let result = await reader.read(); !result.done; result = await reader.read()) {
      size += result.value.byteLength;
      if (size > 65536) {
        await reader.cancel();
        return error(413, 'body_too_large');
      }
      chunks.push(result.value);
    }
    body = new Blob(chunks);
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) return error(503, 'market_api_unavailable');
  const upstream = new URL('http://127.0.0.1:' + port + (portfolio ? '/v1/portfolio/valuation' : '/v1/' + name));
  upstream.search = url.search;
  try {
    const response = await fetcher(upstream, {
      method: request.method, body, ...(portfolio && { headers: { 'Content-Type': 'application/json' } }),
      signal: AbortSignal.timeout(55_000), redirect: 'error',
    });
    const resultHeaders = new Headers(headers);
    for (const header of ['Content-Type', 'Content-Disposition']) {
      const value = response.headers.get(header);
      if (value) resultHeaders.set(header, value);
    }
    return new Response(response.body, { status: response.status, headers: resultHeaders });
  } catch {
    return error(503, 'market_api_unavailable');
  }
}
