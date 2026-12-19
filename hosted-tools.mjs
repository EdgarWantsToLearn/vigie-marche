import { instrumentCatalog } from './instrument-identity.mjs';
import { yahooHistory } from './yahoo-history.mjs';

const routes = new Set(['history', 'price', 'screener', 'compare', 'backtest', 'options', 'execution', 'anomalies', 'report']);
const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };

export async function hostedTools(request, env, fetcher = fetch) {
  const url = new URL(request.url);
  if (url.pathname === '/api/tools/catalog') return Response.json({ instruments: instrumentCatalog() }, { headers });
  const name = url.pathname.startsWith('/api/tools/') ? url.pathname.slice('/api/tools/'.length) : null;
  if (!routes.has(name)) return null;
  if (request.method !== 'GET' || url.search.length > 1000) return Response.json({ error: { code: 'invalid_request' } }, { status: 400, headers });
  const benchmark = name === 'history' && url.searchParams.size === 3 && url.searchParams.get('period') === '6mo' &&
    url.searchParams.get('interval') === '1d' && ['SPY', '^FCHI'].includes(url.searchParams.get('symbol'));
  const publicBenchmark = async () => {
    try { return Response.json(await yahooHistory(url.searchParams.get('symbol'), url.searchParams.get('symbol') === '^FCHI' ? 'EUR' : 'USD', fetcher), { headers }); }
    catch (cause) { console.warn('Public benchmark fetch failed', cause?.message); return Response.json({ error: { code: 'market_source_unavailable' } }, { status: 503, headers }); }
  };
  if (!env.MARKET_API_URL || !env.MARKET_API_TOKEN) {
    if (benchmark) return publicBenchmark();
    console.warn('Market API configuration missing', Boolean(env.MARKET_API_URL), Boolean(env.MARKET_API_TOKEN));
    return Response.json({ error: { code: 'market_api_unconfigured' } }, { status: 503, headers });
  }
  const upstream = new URL('/v1/' + name + url.search, env.MARKET_API_URL);
  try {
    const response = await fetcher(upstream, {
      headers: { Authorization: 'Bearer ' + env.MARKET_API_TOKEN },
      signal: AbortSignal.timeout(55_000), redirect: 'manual',
    });
    if (response.status >= 300 && response.status < 400) {
      return Response.json({ error: { code: 'market_api_redirect' } }, { status: 502, headers });
    }
    if (benchmark && !response.ok) return publicBenchmark();
    const output = new Headers(headers);
    for (const key of ['Content-Type', 'Content-Disposition']) {
      const value = response.headers.get(key);
      if (value) output.set(key, value);
    }
    return new Response(response.body, { status: response.status, headers: output });
  } catch (error) {
    console.warn('Market API fetch failed', error?.name, error?.message);
    if (benchmark) return publicBenchmark();
    return Response.json({ error: { code: 'market_api_unavailable' } }, { status: 503, headers });
  }
}
