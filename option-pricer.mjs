const pdf = x => Math.exp(-x * x / 2) / Math.sqrt(2 * Math.PI);

// Standard normal CDF approximation; maximum absolute error is below 8e-8.
function cdf(x) {
  const z = Math.abs(x);
  const t = 1 / (1 + 0.2316419 * z);
  const tail = pdf(z) * t * (0.319381530 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return x >= 0 ? 1 - tail : tail;
}

export function priceEuropeanOption({ spot, strike, days, rate, volatility, kind }) {
  if (![spot, strike, days, rate, volatility].every(Number.isFinite) ||
      spot <= 0 || spot > 1e9 || strike <= 0 || strike > 1e9 ||
      !Number.isInteger(days) || days < 1 || days > 3650 ||
      rate < -1 || rate > 1 || volatility <= 0 || volatility > 5 ||
      !['call', 'put'].includes(kind)) throw new RangeError('Paramètres de valorisation invalides.');
  const maturity = days / 365;
  const root = Math.sqrt(maturity);
  const d1 = (Math.log(spot / strike) + (rate + volatility ** 2 / 2) * maturity) / (volatility * root);
  const d2 = d1 - volatility * root;
  const discount = Math.exp(-rate * maturity);
  const call = kind === 'call';
  return {
    price: call ? spot * cdf(d1) - strike * discount * cdf(d2) : strike * discount * cdf(-d2) - spot * cdf(-d1),
    delta: call ? cdf(d1) : cdf(d1) - 1,
    gamma: pdf(d1) / (spot * volatility * root),
    vega: spot * pdf(d1) * root / 100,
    theta: (-(spot * pdf(d1) * volatility) / (2 * root) - rate * strike * discount * (call ? cdf(d2) : -cdf(-d2))) / 365,
    rho: (call ? 1 : -1) * strike * maturity * discount * (call ? cdf(d2) : cdf(-d2)) / 100,
  };
}
