import test from 'node:test';
import assert from 'node:assert/strict';
import { tradingViewSymbol } from '../tradingview-symbol.mjs';

test('external chart is limited to verified supported markets and safe symbols', () => {
  assert.equal(tradingViewSymbol({ mic: 'XNAS', ticker: 'AAPL' }), 'NASDAQ:AAPL');
  assert.equal(tradingViewSymbol({ mic: 'XPAR', ticker: 'GLE' }), 'EURONEXT:GLE');
  assert.equal(tradingViewSymbol({ mic: 'XNYS', ticker: 'IBM' }), null);
  assert.equal(tradingViewSymbol({ mic: 'XNAS', ticker: 'AAPL?x=1' }), null);
});
