export function tradingViewSymbol(identity) {
  if (!identity?.ticker || !/^[A-Z0-9.-]{1,20}$/.test(identity.ticker)) return null;
  if (identity.mic === 'XNAS') return 'NASDAQ:' + identity.ticker;
  if (identity.mic === 'XPAR' || identity.mic === 'ALXP') return 'EURONEXT:' + identity.ticker;
  return null;
}
