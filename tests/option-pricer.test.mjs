import test from 'node:test';
import assert from 'node:assert/strict';
import { priceEuropeanOption } from '../option-pricer.mjs';

test('local Black-Scholes pricing matches the existing server reference and put-call parity', () => {
  const params = { spot: 100, strike: 100, days: 365, rate: 0.03, volatility: 0.2 };
  const call = priceEuropeanOption({ ...params, kind: 'call' });
  const put = priceEuropeanOption({ ...params, kind: 'put' });
  assert.ok(Math.abs(call.price - 9.41340338) < 0.0001);
  assert.ok(Math.abs(call.price - put.price - (100 - 100 * Math.exp(-0.03))) < 0.0001);
  assert.ok(call.delta > 0 && put.delta < 0);
  assert.ok(call.gamma > 0 && put.gamma > 0);
});

test('local pricing rejects invalid values instead of displaying a result', () => {
  for (const params of [{ spot: NaN }, { days: 2.5 }, { volatility: 0 }, { kind: 'other' }]) {
    assert.throws(() => priceEuropeanOption({ spot: 100, strike: 100, days: 30, rate: 0.03, volatility: 0.25, kind: 'call', ...params }), RangeError);
  }
});
