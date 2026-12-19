import { validIsin } from './isin.mjs';
import { normalize } from './analysis.mjs';
import { companyTrades } from './history.mjs';
import frenchCatalog from './french-catalog.json' with { type: 'json' };

const euronext = [
  ['FR0000130809', 'GLE', 'Société Générale'],
  ['FR0014003TT8', 'DSY', 'Dassault Systèmes'],
  ['FR0014005HJ9', 'OVH', 'OVH Groupe'],
  ['FR0000052292', 'RMS', 'Hermès International'],
  ['FR0011871128', 'PSP5', 'Amundi PEA S&P 500 UCITS ETF Acc', 'XPAR', 'etfs'],
  ['FR0004045847', 'ALVDM', 'Voyageurs du Monde', 'ALXP'],
  ['FR0010654087', 'ALTXC', 'TXCOM', 'ALXP'],
  ['FR0000065484', 'LSS', 'Lectra'],
  ['FR0011341205', 'NANO', 'Nanobiotix'],
  ['FR0000063935', 'BON', 'Bonduelle'],
  ['FR0000074783', 'PRC', 'Artmarket.com'],
  ['FR0004174233', 'ALBLD', 'Bilendi', 'ALXP'],
].map(([isin, ticker, name, mic = 'XPAR', category = 'equities']) => ({
  isin, ticker, name, mic, currency: 'EUR', yahooSymbol: ticker + '.PA',
  source: 'https://live.euronext.com/fr/product/' + category + '/' + isin + '-' + mic,
}));

const nasdaq = [
  ['0000320193', 'AAPL', 'Apple'],
  ['0000789019', 'MSFT', 'Microsoft'],
  ['0001045810', 'NVDA', 'NVIDIA'],
  ['0001652044', 'GOOGL', 'Alphabet, classe A', 'a'],
  ['0001652044', 'GOOG', 'Alphabet, classe C', 'c'],
].map(([issuerCik, ticker, name, shareClass = null]) => ({
  issuerCik, ticker, name, shareClass, mic: 'XNAS', currency: 'USD', yahooSymbol: ticker,
  source: 'https://www.sec.gov/files/company_tickers_exchange.json',
}));

const french = [...euronext, ...frenchCatalog.filter(item => !euronext.some(known => known.isin === item.isin))
  .map(({ isin, ticker, name }) => ({ isin, ticker, name, currency: 'EUR', yahooSymbol: ticker + '.PA',
    source: 'https://finance.yahoo.com/quote/' + encodeURIComponent(ticker + '.PA') + '/', verifiedOn: '2026-12-19', }))];

const verifiedOn = '2026-12-05';
const normalizedCode = value => typeof value === 'string' ? value.trim().toUpperCase() : value;

function isMatchingShare(security, shareClass) {
  const name = normalize(security).trim();
  if (!/\b(?:common stock|common shares?|capital stock|ordinary shares?)\b/.test(name) ||
      /\b(?:convertible|preferred|preference|options?|warrants?|rights?|units?|derivative|rsu|adr|ads)\b/.test(name)) {
    return false;
  }
  const classes = new Set([...name.matchAll(/\bclass\s+([a-z0-9]+)\b/g)].map(([, value]) => value));
  return shareClass == null ? classes.size === 0 : classes.size === 1 && classes.has(shareClass);
}

export function resolveInstrument(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { status: 'invalid' };
  let { isin, issuerCik, ticker, mic, currency, security } = input;
  if ([isin, ticker, mic, currency, security].some(value => value != null && typeof value !== 'string')) {
    return { status: 'invalid' };
  }
  isin = normalizedCode(isin);
  ticker = normalizedCode(ticker);
  mic = normalizedCode(mic);
  currency = normalizedCode(currency);
  if ((isin && !validIsin(isin)) || (mic && !/^[A-Z0-9]{4}$/.test(mic)) ||
      (currency && !/^[A-Z]{3}$/.test(currency)) ||
      (issuerCik && !/^\d{1,10}$/.test(issuerCik))) return { status: 'invalid' };
  if (!isin && (!issuerCik || !ticker || typeof security !== 'string' || !security.trim())) {
    return { status: 'incomplete' };
  }

  const cik = issuerCik ? String(issuerCik).padStart(10, '0') : null;
  const instrument = isin ? french.find(item => item.isin === isin) : nasdaq.find(item => item.ticker === ticker);
  if (!instrument) return { status: 'unverified' };
  if ((cik && instrument.issuerCik !== cik) || (ticker && instrument.ticker !== ticker) ||
      (mic && instrument.mic && instrument.mic !== mic) || (currency && instrument.currency !== currency) ||
      (!isin && !isMatchingShare(security, instrument.shareClass))) return { status: 'conflict' };

  const { shareClass, ...identity } = instrument;
  return {
    status: 'verified',
    instrument: { ...identity, verifiedOn: identity.verifiedOn ?? verifiedOn, quoteSource: 'https://finance.yahoo.com/quote/' + instrument.yahooSymbol + '/' },
  };
}

export function companyDisclosureIsin(filings, requested) {
  const identifiers = new Set(filings.map(row => row.isin)
    .filter(isin => typeof isin === 'string' && validIsin(isin)));
  if (requested) return identifiers.has(requested) ? requested : null;
  return identifiers.size === 1 ? [...identifiers][0] : null;
}

export function companyInstrument(rows, company) {
  if (!company) return null;
  const filings = companyTrades(rows, company.market, company.issuer);
  if (company.market === 'US') {
    const instruments = new Map();
    for (const row of filings) {
      if (row.isShare !== true) continue;
      const { instrument } = resolveInstrument(row);
      if (instrument) instruments.set(instrument.yahooSymbol, instrument);
    }
    return instruments.size === 1 ? [...instruments.values()][0] : null;
  }
  if (company.market !== 'FR') return null;
  const isin = companyDisclosureIsin(filings, company.isin);
  return isin ? resolveInstrument({ isin }).instrument ?? null : null;
}

export function instrumentCatalog() {
  return [...french, ...nasdaq].map(({ shareClass, ...item }) => ({ ...item, verifiedOn: item.verifiedOn ?? verifiedOn }));
}

export function catalogCompanyInstrument(company) {
  if (!company || !['FR', 'US'].includes(company.market) || typeof company.issuer !== 'string') return null;
  const instrument = company.market === 'FR'
    ? french.find(item => item.isin === company.isin)
    : nasdaq.find(item => item.ticker === company.ticker);
  if (!instrument || normalize(instrument.name) !== normalize(company.issuer)) return null;
  const { shareClass, ...identity } = instrument;
  return { ...identity, verifiedOn: identity.verifiedOn ?? verifiedOn, quoteSource: 'https://finance.yahoo.com/quote/' + instrument.yahooSymbol + '/' };
}

export function listedNasdaqShare(issuerCik, ticker) {
  if (!/^\d{1,10}$/.test(issuerCik ?? '') || !/^[A-Z]{1,6}$/.test(ticker ?? '')) return null;
  return nasdaq.find(item => item.issuerCik === issuerCik.padStart(10, '0') && item.ticker === ticker) ?? null;
}
