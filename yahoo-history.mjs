export async function yahooHistory(symbol, currency, fetcher = fetch) {
  let response;
  let lastError;
  for (const host of ['query1.finance.yahoo.com', 'query2.finance.yahoo.com']) {
    const url = new URL('https://' + host + '/v8/finance/chart/' + encodeURIComponent(symbol));
    url.search = new URLSearchParams({ range: '6mo', interval: '1d' });
    try {
      response = await fetcher(url, { signal: AbortSignal.timeout(12_000), redirect: 'manual' });
      if (response.ok) break;
      lastError = 'HTTP ' + response.status + ' from ' + host;
    } catch (error) { lastError = error?.message; }
  }
  if (!response?.ok) throw new Error(lastError || 'market_source_unavailable');
  const result = (await response.json())?.chart?.result?.[0];
  const meta = result?.meta;
  if (meta?.symbol !== symbol || (currency && meta.currency !== currency)) throw new Error('market_identity_mismatch');
  const timestamps = result?.timestamp;
  const quote = result?.indicators?.quote?.[0]?.close;
  const adjusted = result?.indicators?.adjclose?.[0]?.adjclose;
  if (!Array.isArray(timestamps) || !Array.isArray(quote) || timestamps.length !== quote.length) throw new Error('invalid_market_series');
  const prices = Array.isArray(adjusted) && adjusted.length === quote.length ? adjusted : quote;
  const bars = timestamps.map((seconds, index) => ({ timestamp: new Date(seconds * 1000).toISOString(), close: prices[index] }))
    .filter(bar => Number.isFinite(bar.close) && bar.close > 0);
  if (!bars.length || bars.length > 200) throw new Error('invalid_market_series');
  return { symbol, currency: meta.currency, source: 'yahoo_finance', price_basis: prices === adjusted ? 'adjusted' : 'close',
    as_of: bars.at(-1).timestamp, fetched_at: new Date().toISOString(), bars };
}
