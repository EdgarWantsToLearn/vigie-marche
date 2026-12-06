import { validIsin } from './isin.mjs';
import { listedNasdaqShare, resolveInstrument } from './instrument-identity.mjs';

const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const error = (status, code) => Response.json({ error: { code } }, { status, headers });

export async function companyMarketResponse(request, port, fetcher = fetch) {
  if (request.method !== 'GET') return error(405, 'method_not_allowed');
  const query = new URL(request.url).searchParams;
  const isin = query.get('isin');
  const cik = query.get('cik');
  const ticker = query.get('ticker');
  let instrument;
  if (query.size === 1 && validIsin(isin)) ({ instrument } = resolveInstrument({ isin }));
  else if (query.size === 2 && cik && ticker) instrument = listedNasdaqShare(cik, ticker);
  else return error(400, 'invalid_identifier');
  if (!instrument) return error(404, 'unknown_instrument');
  if (!Number.isInteger(port) || port < 1 || port > 65535) return error(503, 'market_api_unavailable');
  const url = new URL('http://127.0.0.1:' + port + '/v1/history');
  url.search = new URLSearchParams({ symbol: instrument.yahooSymbol, period: '6mo', interval: '1d' });
  try {
    const response = await fetcher(url, { signal: AbortSignal.timeout(12_000), redirect: 'error' });
    if (response.status === 404) return error(404, 'no_market_data');
    if (!response.ok) return error(502, 'market_source_unavailable');
    const { bars, symbol, currency, as_of, fetched_at, source, price_basis } = await response.json();
    if (symbol !== instrument.yahooSymbol || currency !== instrument.currency || source !== 'yahoo_finance' ||
        !Number.isFinite(Date.parse(as_of)) || !Number.isFinite(Date.parse(fetched_at)) ||
        !Array.isArray(bars) || !bars.length || bars.length > 200 ||
        !bars.every(bar => bar && Number.isFinite(Date.parse(bar.timestamp)) && Number.isFinite(bar.close) && bar.close > 0)) {
      return error(502, 'unexpected_market_data');
    }
    return Response.json({ symbol, currency, as_of, fetched_at, source, price_basis,
      bars: bars.map(({ timestamp, close }) => ({ timestamp, close })) }, { headers });
  } catch {
    return error(503, 'market_api_unavailable');
  }
}
