import { validIsin } from './isin.mjs';
import { recentPeaReference } from './pea-reference.mjs';
import { tradingViewSymbol } from './tradingview-symbol.mjs';

const $ = id => document.getElementById(id);
const dayFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: 'UTC' });
const receiptFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
const priceFormat = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 4 });
const svgNs = 'http://www.w3.org/2000/svg';
const fiveMinutes = 300_000;
let current;

function node(tag, value, className) {
  const element = document.createElement(tag);
  element.textContent = value;
  if (className) element.className = className;
  return element;
}

function svgNode(tag, attributes) {
  const element = document.createElementNS(svgNs, tag);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

function sourceLink(text, url) {
  if (typeof url !== 'string' || !url.startsWith('https://')) return text;
  return Object.assign(node('a', text, 'source'), { href: url, target: '_blank', rel: 'noopener noreferrer' });
}

function replaceContents(target, ...children) {
  const active = document.activeElement;
  const href = active?.href && target.contains(active) ? active.href : '';
  target.replaceChildren(...children);
  if (href) [...target.querySelectorAll('a')].find(link => link.href === href)?.focus({ preventScroll: true });
}

function timestampDay(timestamp) {
  return typeof timestamp === 'string' ? Date.parse(timestamp.slice(0, 10)) : NaN;
}

function sessionDate(timestamp) {
  const day = timestampDay(timestamp);
  return Number.isFinite(day) ? dayFormat.format(day) : '';
}

function price(value, currency) {
  return priceFormat.format(value) + (currency ? ' ' + currency : '');
}

function chartFigure(points, currency) {
  const first = points[0];
  const last = points.at(-1);
  const values = points.map(point => point.value);
  const minimum = Math.min(...values);
  const maximum = Math.max(...values);
  const padding = (maximum - minimum) * 0.06 || Math.max(Math.abs(minimum) * 0.02, 0.01);
  const lower = minimum - padding;
  const upper = maximum + padding;
  const width = 1000;
  const height = 220;
  const elapsed = last.day - first.day;
  const x = point => elapsed ? width * (point.day - first.day) / elapsed : width / 2;
  const y = point => height * (upper - point.value) / (upper - lower);
  const svg = svgNode('svg', { viewBox: '0 0 1000 220', preserveAspectRatio: 'none', focusable: 'false' });
  for (const position of [0, height / 2, height]) {
    svg.append(svgNode('line', { x1: 0, x2: width, y1: position, y2: position, class: 'market-chart-grid' }));
  }
  if (points.length === 1) {
    svg.append(svgNode('line', { x1: x(first), x2: x(first) + 1, y1: y(first), y2: y(first), class: 'market-chart-series' }));
  } else {
    svg.append(svgNode('polyline', {
      points: points.map(point => x(point).toFixed(2) + ',' + y(point).toFixed(2)).join(' '),
      class: 'market-chart-series',
    }));
  }
  const start = dayFormat.format(first.day);
  const end = dayFormat.format(last.day);
  const prices = node('div', '', 'market-chart-prices');
  for (const value of [upper, (lower + upper) / 2, lower]) prices.append(node('span', priceFormat.format(value)));
  const dates = node('div', '', 'market-chart-dates');
  dates.append(node('span', start));
  if (end !== start) dates.append(node('span', end));
  const plot = node('div', '', 'market-chart');
  plot.setAttribute('aria-hidden', 'true');
  plot.append(prices, svg, dates);
  const caption = start === end
    ? 'Clôture du ' + end + ' · ' + price(last.value, currency)
    : 'Du ' + start + ' au ' + end + ' · De ' + price(first.value, currency) + ' à ' + price(last.value, currency) +
      ' · Plus bas ' + price(minimum, currency) + ' · Plus haut ' + price(maximum, currency);
  const figure = node('figure', '');
  figure.append(plot, node('figcaption', caption, 'view-note'));
  return figure;
}

function showMarket(identity, data) {
  const pointsByDay = new Map();
  for (const bar of data?.bars ?? []) {
    const day = timestampDay(bar?.timestamp);
    if (Number.isFinite(bar?.close) && Number.isFinite(day)) pointsByDay.set(day, { day, value: bar.close });
  }
  const points = [...pointsByDay.values()].sort((a, b) => a.day - b.day);
  if (!points.length) return false;
  if (data.symbol !== identity.yahooSymbol || data.source !== 'yahoo_finance' ||
      (data.currency && identity.currency && data.currency !== identity.currency)) {
    throw new Error('Données de cotation non concordantes');
  }
  const last = points.at(-1);
  const session = sessionDate(data.as_of) || dayFormat.format(last.day);
  const receipt = Date.parse(data.fetched_at);
  const basis = data.price_basis === 'adjusted' ? 'Clôture ajustée' : 'Clôture';
  const title = node('p', basis + ' · ' + price(last.value, data.currency), 'company-market-price');
  const context = node('p', [data.symbol, 'Séance du ' + session,
    data.currency ? 'Devise ' + data.currency : 'Devise non indiquée',
    data.cache_status === 'saved' ? 'Dernière série enregistrée, actualisation momentanément indisponible' : '',
    Number.isFinite(receipt) ? 'Données reçues le ' + receiptFormat.format(receipt) + ' (heure locale)' : '',
  ].filter(Boolean).join(' · '), 'view-note');
  const footer = node('p', 'Données éventuellement différées · ', 'view-note');
  footer.append(sourceLink('Source Yahoo Finance', 'https://finance.yahoo.com/quote/' + encodeURIComponent(data.symbol) + '/'));
  replaceContents($('company-market-content'), title, context, chartFigure(points, data.currency), footer);
  $('company-market-status').textContent = 'Historique des clôtures quotidiennes';
  return true;
}

function showTradingView(identity) {
  const symbol = tradingViewSymbol(identity);
  if (!symbol) return false;
  const wrapper = node('div', '', 'tradingview-widget-container');
  const chart = node('div', '', 'tradingview-widget-container__widget');
  const script = document.createElement('script');
  script.src = 'https://s3.tradingview.com/external-embedding/embed-widget-advanced-chart.js';
  script.async = true;
  script.textContent = JSON.stringify({ autosize: true, symbol, interval: 'D', timezone: 'Etc/UTC', theme: 'light',
    style: '1', locale: 'fr', allow_symbol_change: false, hide_top_toolbar: true, save_image: false });
  const link = sourceLink('Ouvrir ' + symbol + ' sur TradingView',
    'https://www.tradingview.com/chart/?symbol=' + encodeURIComponent(symbol));
  const note = node('p', 'Graphique TradingView · cours éventuellement différés · ', 'view-note');
  note.append(link);
  wrapper.append(chart, script);
  replaceContents($('company-market-content'), wrapper, note);
  $('company-market-status').textContent = 'Graphique de cotation externe pour ce titre vérifié.';
  return true;
}

export function renderPeaEvidence(target, result) {
  const messages = { eligible: 'Éligible au PEA', ineligible: 'Non éligible au PEA' };
  const message = messages[result?.status];
  if (!message) {
    target.textContent = 'Éligibilité au PEA non confirmée.';
    return false;
  }
  const checked = sessionDate(result.checkedOn);
  const dateLabel = result.reference ? 'Dernière vérification le ' : 'Vérifié le ';
  const text = message + (checked ? ' · ' + dateLabel + checked : '');
  const source = result.provider ? [' · ', sourceLink('Source ' + result.provider, result.source)] : [];
  replaceContents(target, text, ...source);
  return true;
}

async function getJson(path, signal, timeout) {
  const response = await fetch(path, { signal: AbortSignal.any([signal, AbortSignal.timeout(timeout)]) });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error('Service indisponible');
  return response.json();
}

function refreshMarket(state, query) {
  return getJson('/api/company-market?' + query, state.controller.signal, 58_000).then(result => {
    if (current !== state) return;
    if (showMarket(state.identity, result)) state.hasMarket = true;
    else {
      $('company-market-status').textContent = state.hasMarket
        ? 'Aucun cours supplémentaire disponible. Dernière série reçue affichée.' : 'Aucun cours disponible pour cet instrument.';
    }
    state.marketUntil = Date.now() + fiveMinutes;
  }).catch(() => {
    if (current !== state) return;
    if (!state.hasMarket && !showTradingView(state.identity)) $('company-market-status').textContent = 'Service de cotation indisponible.';
    else if (state.hasMarket) $('company-market-status').textContent = 'Actualisation indisponible. Dernière série reçue affichée.';
    state.marketUntil = Date.now() + 30_000;
  });
}

export async function loadPeaEvidence(isin, signal = new AbortController().signal) {
  if (location.protocol === 'file:') return recentPeaReference(isin);
  const query = new URLSearchParams({ isin });
  const result = await getJson('/api/pea?' + query, signal, 7_000);
  const evidence = result?.instruments?.[isin];
  return (evidence?.expiresAt ?? Infinity) > Date.now() ? evidence : null;
}

function refreshPea(state) {
  return loadPeaEvidence(state.peaIsin, state.controller.signal).then(evidence => {
    if (current !== state) return;
    const now = Date.now();
    const expires = evidence?.expiresAt ?? Infinity;
    const verified = renderPeaEvidence($('company-pea-status'), evidence);
    state.peaUntil = verified ? Math.min(expires, now + fiveMinutes) : now + 60_000;
  }).catch(() => {
    if (current !== state) return;
    $('company-pea-status').textContent = 'Vérification PEA indisponible.';
    state.peaUntil = Date.now() + 30_000;
  });
}

export async function renderCompanyMarket(identity, peaIsin = identity?.isin) {
  const french = identity?.isin?.startsWith('FR') && validIsin(identity.isin);
  const american = identity?.mic === 'XNAS' && Boolean(identity.issuerCik && identity.ticker);
  const supported = french || american;
  const eligibleForCheck = validIsin(peaIsin);
  const key = JSON.stringify([supported ? identity.yahooSymbol : null, eligibleForCheck ? peaIsin : null]);
  if (!current || current.key !== key) {
    current?.controller.abort();
    current = { key, identity, peaIsin, controller: new AbortController(), marketUntil: 0, peaUntil: 0 };
    $('company-market-content').replaceChildren();
    $('company-market-content').setAttribute('data-quote-supported', String(supported));
    $('company-market-status').textContent = supported
      ? 'Chargement de la cotation…' : 'Aucune cotation vérifiée pour cet instrument.';
    $('company-pea-status').textContent = eligibleForCheck
      ? 'Vérification de l’éligibilité au PEA…' : 'Aucune vérification pour cet instrument.';
  }
  if (!supported && !eligibleForCheck) return;
  if (location.protocol === 'file:') {
    if (supported) $('company-market-status').textContent = 'La cotation nécessite le serveur local de l’essai.';
    if (eligibleForCheck) renderPeaEvidence($('company-pea-status'), recentPeaReference(peaIsin));
    return;
  }
  const state = current;
  if (state.pending) return state.pending;
  const now = Date.now();
  const query = supported && new URLSearchParams(french
    ? { isin: identity.isin } : { cik: identity.issuerCik, ticker: identity.ticker });
  state.pending = Promise.all([
    supported && now >= state.marketUntil && refreshMarket(state, query),
    eligibleForCheck && now >= state.peaUntil && refreshPea(state),
  ]).finally(() => { state.pending = null; });
  return state.pending;
}
