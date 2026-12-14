import { priceEuropeanOption } from './option-pricer.mjs';

const $ = id => document.getElementById(id);
const decimal = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 4 });
const days = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: 'UTC' });
const periods = [['1mo', '1 mois'], ['3mo', '3 mois'], ['6mo', '6 mois'], ['1y', '1 an'], ['2y', '2 ans']];
const strategies = [['rsi', 'Seuils RSI'], ['sma_cross', 'Croisement de moyennes mobiles'], ['bollinger', 'Bandes de Bollinger']];
const tones = ['#c4f88b', '#a8caff', '#ffc2a3', '#f7a7ea', '#6ee6cc', '#fbdf8d', '#aab4fb', '#ff928c'];
const maximumSymbols = 8;
const views = new WeakSet();
let catalog;

function node(tag, value = '', className = '') {
  const element = document.createElement(tag);
  element.textContent = value;
  if (className) element.className = className;
  return element;
}

function number(value, suffix = '') {
  return typeof value === 'number' && Number.isFinite(value) ? decimal.format(value) + suffix : '—';
}

function timestamp(value) {
  return typeof value === 'string' ? Date.parse(value.slice(0, 10)) : NaN;
}

function date(value) {
  const time = timestamp(value);
  return Number.isFinite(time) ? days.format(time) : '—';
}

function selectField(name, label, options, value) {
  const input = node('select');
  input.name = name;
  for (const [option, text] of options) input.add(new Option(text, option, false, value === option));
  return field(label, input);
}

function numberField(name, label, value, min, max, step = 'any') {
  const input = Object.assign(node('input'), { name, type: 'number', value, min, max, step, required: true });
  return field(label, input);
}

function field(label, input) {
  const wrapper = node('label', '', 'tool-field');
  wrapper.append(node('span', label), input);
  return wrapper;
}

function action(label, value) {
  return Object.assign(node('button', label, 'button'), { type: 'submit', value });
}

function fields(...children) {
  const group = node('div', '', 'tool-fields');
  group.append(...children);
  return group;
}

function panel(parent, title, copy, controls, submit) {
  const section = node('section', '', 'tool-card board');
  const form = node('form', '', 'tool-form');
  const status = node('p', '', 'tool-status');
  status.setAttribute('role', 'status');
  const result = node('div', '', 'tool-result');
  form.append(...controls);
  section.append(node('h2', title), node('p', copy, 'view-note'), form, status, result);
  parent.append(section);
  let busy = false;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy) return;
    busy = true;
    const buttons = [...form.querySelectorAll('button[type="submit"]')];
    buttons.forEach(button => button.setAttribute('aria-disabled', 'true'));
    status.textContent = 'Calcul en cours…';
    try {
      await submit(new FormData(form), status, result, event.submitter?.value);
    } catch (error) {
      console.error('Erreur de calcul de l’outil', error);
      status.textContent = (error instanceof ToolError ? error.message : 'Le service de données est indisponible.') +
        (result.childElementCount ? ' Le résultat précédemment affiché est conservé.' : '');
    } finally {
      busy = false;
      buttons.forEach(button => button.removeAttribute('aria-disabled'));
    }
  });
}

class ToolError extends Error {}

function request(path, params, timeout = 58_000) {
  const query = params && new URLSearchParams(params).toString();
  return fetch(path + (query ? '?' + query : ''), { signal: AbortSignal.timeout(timeout) }).then(response => {
    if (response.ok) return response;
    const message = {
      400: 'Paramètres refusés. Vérifie la sélection et les valeurs saisies.',
      404: 'Données insuffisantes pour cette sélection.',
      422: 'L’historique disponible est trop court pour effectuer ce calcul.',
      429: 'Le service est occupé. Réessaie dans quelques instants.',
    }[response.status] || 'Le service de données est indisponible.';
    throw new ToolError(message);
  });
}

const tool = (name, params) => request('/api/tools/' + name, params);

function instruments() {
  catalog ??= tool('catalog').then(response => response.json()).then(data => {
    if (!Array.isArray(data.instruments) || !data.instruments.length) throw new ToolError('Catalogue vide.');
    return data.instruments.filter(item => item.yahooSymbol && item.name);
  }).catch(error => {
    catalog = null;
    throw error;
  });
  return catalog;
}

async function openView(id, draw) {
  const target = $(id);
  if (!target || views.has(target)) return;
  views.add(target);
  const status = node('p', 'Chargement du catalogue…', 'view-note');
  status.setAttribute('role', 'status');
  target.replaceChildren(status);
  try {
    const entries = await instruments();
    target.replaceChildren();
    draw(target, entries);
  } catch {
    status.textContent = 'Le catalogue des instruments est indisponible.';
    const retry = Object.assign(node('button', 'Réessayer', 'button'), { type: 'button' });
    retry.addEventListener('click', () => {
      views.delete(target);
      openView(id, draw);
    });
    target.replaceChildren(status, retry);
  }
}

function instrumentField(entries) {
  const options = entries.map(item => [item.yahooSymbol, item.name + ' · ' + item.ticker]);
  return selectField('symbol', 'Instrument', options, options[0]?.[0]);
}

function instrumentChoices(entries, preselected = 2) {
  const group = node('fieldset', '', 'tool-symbols');
  group.append(node('legend', 'Instruments · 8 maximum'));
  const options = node('div', '', 'tool-symbol-options');
  entries.forEach((item, index) => {
    const input = Object.assign(node('input'), {
      type: 'checkbox', name: 'symbols', value: item.yahooSymbol, checked: index < preselected,
    });
    const label = node('label', '', 'tool-symbol');
    label.append(input, node('span', item.name + ' · ' + item.ticker));
    options.append(label);
  });
  group.append(options);
  return group;
}

function selected(data, minimum) {
  const symbols = data.getAll('symbols');
  if (symbols.length < minimum || symbols.length > maximumSymbols) {
    throw new ToolError('Sélectionne entre ' + minimum + ' et ' + maximumSymbols + ' instruments.');
  }
  return symbols;
}

function table(caption, headers, rows) {
  if (!rows.length) return node('p', 'Aucun résultat pour cette sélection.', 'view-note');
  const frame = node('div', '', 'tool-table board');
  frame.tabIndex = 0;
  frame.setAttribute('role', 'region');
  frame.setAttribute('aria-label', caption);
  const grid = node('table');
  grid.append(node('caption', caption, 'sr'));
  const head = node('thead');
  const heading = node('tr');
  for (const label of headers) heading.append(Object.assign(node('th', label), { scope: 'col' }));
  head.append(heading);
  const body = node('tbody');
  for (const columns of rows) {
    const row = node('tr');
    for (const value of columns) row.append(node('td', value ?? '—'));
    body.append(row);
  }
  grid.append(head, body);
  frame.append(grid);
  return frame;
}

function statistics(items) {
  const list = node('dl', '', 'tool-metrics');
  for (const [label, value] of items) {
    const item = node('div');
    item.append(node('dt', label), node('dd', value));
    list.append(item);
  }
  return list;
}

function svg(tag, attributes) {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  return element;
}

function seriesChart(series, label, unit = '') {
  const width = 900;
  const height = 190;
  const lines = series.map(({ symbol, points }, index) => ({
    symbol, color: tones[index % tones.length],
    points: points.map(point => ({ date: timestamp(point.timestamp), value: point.value }))
      .filter(point => Number.isFinite(point.date) && Number.isFinite(point.value)).sort((a, b) => a.date - b.date),
  })).filter(line => line.points.length);
  if (!lines.length) return node('p', 'Aucune série à tracer.', 'view-note');
  const points = lines.flatMap(line => line.points);
  const values = points.map(point => point.value);
  const times = points.map(point => point.date);
  const minTime = Math.min(...times);
  const maxTime = Math.max(...times);
  const minValue = Math.min(...values);
  const maxValue = Math.max(...values);
  const padding = (maxValue - minValue) * 0.06 || 1;
  const lower = minValue - padding;
  const upper = maxValue + padding;
  const chart = svg('svg', { viewBox: '0 0 900 190', preserveAspectRatio: 'none', focusable: 'false' });
  for (const y of [0, height / 2, height]) chart.append(svg('line', { x1: 0, x2: width, y1: y, y2: y, class: 'tool-gridline' }));
  for (const line of lines) {
    const coordinates = line.points.map(point => {
      const x = maxTime === minTime ? width / 2 : (point.date - minTime) / (maxTime - minTime) * width;
      const y = (upper - point.value) / (upper - lower) * height;
      return x.toFixed(2) + ',' + y.toFixed(2);
    });
    if (coordinates.length === 1) coordinates.push((Number(coordinates[0].split(',')[0]) + 1) + ',' + coordinates[0].split(',')[1]);
    chart.append(svg('polyline', { points: coordinates.join(' '), stroke: line.color, class: 'tool-series' }));
  }
  const figure = node('figure', '', 'tool-chart');
  const plot = node('div', '', 'tool-chart-plot');
  plot.setAttribute('aria-hidden', 'true');
  const axis = node('div', '', 'tool-chart-axis');
  axis.append(...[upper, (upper + lower) / 2, lower].map(value => node('span', number(value))));
  plot.append(axis, chart);
  const legend = node('ul', '', 'tool-legend');
  for (const [index, line] of lines.entries()) {
    const first = line.points[0];
    const last = line.points.at(-1);
    const detail = days.format(first.date) + ' au ' + days.format(last.date) + ' · ' + number(first.value, unit) + ' → ' + number(last.value, unit);
    const symbol = node('strong', line.symbol || 'Capital');
    symbol.style.color = tones[index % tones.length];
    const item = node('li');
    item.append(symbol, ' · ' + detail);
    legend.append(item);
  }
  figure.append(node('figcaption', label), plot, legend);
  return figure;
}

function unavailable(data) {
  if (!data.errors?.length) return '';
  return ' · Données indisponibles pour ' + data.errors.map(item => item.symbol).join(', ');
}

function sourceNote() {
  return node('p', 'Cours Yahoo Finance, éventuellement différés.', 'view-note');
}

async function eligibleSelection(symbols, entries) {
  const items = entries.filter(item => symbols.includes(item.yahooSymbol) && item.isin);
  if (!items.length) return [];
  const params = items.map(item => ['isin', item.isin]);
  const response = await request('/api/pea', params, 9_000);
  const { instruments: evidence } = await response.json();
  return items.filter(item => evidence?.[item.isin]?.status === 'eligible' &&
    (evidence[item.isin].expiresAt ?? Infinity) > Date.now()).map(item => item.yahooSymbol);
}

async function explore(data, status, result, mode, entries) {
  const comparison = mode === 'compare';
  const minimum = comparison ? 2 : 1;
  const selectedSymbols = selected(data, minimum);
  const symbols = data.has('pea') ? await eligibleSelection(selectedSymbols, entries) : selectedSymbols;
  const excluded = selectedSymbols.length - symbols.length;
  if (symbols.length < minimum) throw new ToolError('Nombre insuffisant d’instruments dont l’éligibilité PEA est confirmée.');
  const response = await tool(comparison ? 'compare' : 'screener', { symbols: symbols.join(','), period: data.get('period') });
  const payload = await response.json();
  const peaNote = excluded ? ' · ' + excluded + ' exclus par le filtre PEA' : '';
  if (comparison) {
    const series = payload.series ?? [];
    result.replaceChildren(sourceNote(), seriesChart(series, 'Clôtures normalisées en base 100 dans chaque devise'),
      table('Synthèse de la comparaison', ['Symbole', 'Devise', 'Dernière séance', 'Variation'],
        series.map(item => [item.symbol, item.currency, date(item.as_of), number(item.points.at(-1)?.value - 100, ' %')])));
    status.textContent = series.length + ' séries disponibles' + peaNote + unavailable(payload);
  } else {
    const signals = { 'N/A': 'Indisponible' };
    const rows = [...(payload.rows ?? [])].sort((a, b) => (b.return_pct ?? -Infinity) - (a.return_pct ?? -Infinity));
    result.replaceChildren(sourceNote(), table('Résultats du screener', ['Symbole', 'Séance', 'Cours', 'Variation', 'RSI', 'MM20', 'MM50', 'Signal technique'],
      rows.map(row => [row.symbol, date(row.as_of), number(row.price, row.currency ? ' ' + row.currency : ''), number(row.return_pct, ' %'),
        number(row.rsi), number(row.sma_20), number(row.sma_50), signals[row.signal] ?? row.signal])));
    status.textContent = rows.length + ' résultats' + peaNote + unavailable(payload);
  }
}

function drawExplorer(target, entries) {
  const pea = Object.assign(node('input'), { type: 'checkbox', name: 'pea' });
  const peaLabel = node('label', '', 'tool-symbol');
  peaLabel.append(pea, 'Éligibilité au PEA confirmée uniquement');
  panel(target, 'Screener et comparaison',
    'Sélectionne des instruments du catalogue. Le screener classe les résultats par variation sur la période choisie.',
    [instrumentChoices(entries), fields(selectField('period', 'Période', periods, '6mo'), peaLabel),
      fields(action('Lancer le screener', 'screener'), action('Comparer en base 100', 'compare'))],
    (data, status, result, mode) => explore(data, status, result, mode, entries));
}

const periodField = value => selectField('period', 'Période', periods, value);
const strategyField = () => selectField('strategy', 'Stratégie', strategies, 'rsi');
const capitalField = () => numberField('capital', 'Capital initial dans la devise du titre', 10000, 1, 100000000);
const simulationParams = data => Object.fromEntries(['symbol', 'period', 'strategy', 'capital'].map(name => [name, data.get(name)]));

async function backtest(data, status, result) {
  const response = await tool('backtest', simulationParams(data));
  const payload = await response.json();
  const values = payload.metrics ?? {};
  const currency = payload.currency ? ' ' + payload.currency : '';
  result.replaceChildren(sourceNote(), statistics([
    ['Rendement simulé', number(values.total_return_pct, ' %')],
    ['Achat et conservation', number(values.bh_return_pct, ' %')],
    ['Baisse maximale', number(values.max_drawdown, ' %')],
    ['Ratio de Sharpe', number(values.sharpe_ratio)],
    ['Positions gagnantes', number(values.win_rate, ' %')],
    ['Capital final', number(values.final_value, currency)],
  ]), seriesChart([{ symbol: payload.symbol, points: payload.equity ?? [] }], 'Évolution du capital simulé', currency),
  table('Opérations simulées les plus récentes', ['Entrée', 'Cours d’entrée', 'Sortie', 'Cours de sortie', 'Rendement'],
    (payload.trades ?? []).slice(-30).reverse().map(trade => [date(trade.entry_timestamp), number(trade.entry_price, currency),
      date(trade.exit_timestamp), number(trade.exit_price, currency), number(trade.return_pct, ' %')])));
  status.textContent = 'Simulation terminée · ' + payload.symbol + ' · Dernière séance ' + date(payload.as_of);
}

export async function options(data, status, result) {
  const params = Object.fromEntries(data);
  params.rate = Number(params.rate) / 100;
  params.volatility = Number(params.volatility) / 100;
  for (const key of ['spot', 'strike', 'days']) params[key] = Number(params[key]);
  let values;
  try { values = priceEuropeanOption(params); }
  catch { throw new ToolError('Paramètres refusés. Vérifie les valeurs saisies.'); }
  const labels = [['price', 'Prix théorique'], ['delta', 'Delta'], ['gamma', 'Gamma'], ['vega', 'Vega'], ['theta', 'Thêta'], ['rho', 'Rhô']];
  result.replaceChildren(statistics(labels.map(([name, label]) => [label, number(values[name])])));
  status.textContent = 'Valorisation terminée · ' + (params.kind === 'put' ? 'Option de vente' : 'Option d’achat');
}

async function execution(data, status, result) {
  const response = await tool('execution', Object.fromEntries(data));
  const payload = await response.json();
  const currency = payload.currency ? ' ' + payload.currency : '';
  result.replaceChildren(sourceNote(), statistics([
    ['Cours de clôture', number(payload.close, currency)],
    ['Moyenne pondérée par les volumes (VWAP)', number(payload.vwap, currency)],
    ['Moyenne des séances (TWAP)', number(payload.twap, currency)],
    ['Séances utilisées', number(payload.observations)],
  ]));
  status.textContent = payload.symbol + ' · Dernière séance ' + date(payload.as_of);
}

async function anomalies(data, status, result) {
  const symbols = selected(data, 1);
  const response = await tool('anomalies', { symbols: symbols.join(','), period: data.get('period') });
  const payload = await response.json();
  const flags = { volume_spike: 'Volume inhabituel', price_move: 'Variation inhabituelle du cours' };
  const rows = payload.rows ?? [];
  result.replaceChildren(sourceNote(), table('Observations de marché', ['Symbole', 'Séance', 'Variation', 'Ratio de volume', 'Observations'],
    rows.map(row => [row.symbol, date(row.as_of), number(row.return_pct, ' %'), number(row.volume_ratio, ' ×'),
      row.flags?.map(flag => flags[flag] ?? flag).join(' · ') || 'Aucun seuil dépassé'])));
  status.textContent = rows.length + ' observations' + unavailable(payload);
}

let reportUrl;
async function report(data, status, result) {
  const format = data.get('format');
  const params = { ...simulationParams(data), format };
  const response = await tool('report', params);
  const blob = await response.blob();
  if (!blob.size) throw new ToolError('Le rapport est vide.');
  if (reportUrl) URL.revokeObjectURL(reportUrl);
  reportUrl = URL.createObjectURL(blob);
  const link = Object.assign(node('a', 'Télécharger le rapport ' + format.toUpperCase(), 'button'), {
    href: reportUrl, download: 'vigie-marche-' + params.symbol + '.' + format,
  });
  result.replaceChildren(link);
  status.textContent = 'Le rapport est prêt.';
}

function drawAdvanced(target, entries) {
  panel(target, 'Test historique de stratégie',
    'Simule la stratégie au cours de clôture ajusté de la séance suivante, sans frais.',
    [fields(instrumentField(entries), periodField('1y'), strategyField(), capitalField()),
      action('Lancer la simulation')], backtest);
  panel(target, 'Valorisation d’options',
    'Calcule le prix théorique et les sensibilités d’une option européenne avec le modèle Black-Scholes sans dividendes.',
    [fields(selectField('kind', 'Type d’option', [['call', 'Achat (call)'], ['put', 'Vente (put)']], 'call'),
      numberField('spot', 'Cours du sous-jacent', 100, 0.0001, 100000000),
      numberField('strike', 'Prix d’exercice', 100, 0.0001, 100000000),
      numberField('days', 'Jours avant l’échéance', 30, 1, 1825, 1),
      numberField('volatility', 'Volatilité annuelle (%)', 25, 0.1, 300),
      numberField('rate', 'Taux sans risque (%)', 3.5, -25, 100)),
    action('Valoriser l’option')], options);
  panel(target, 'Repères d’exécution',
    'Compare des moyennes calculées à partir des barres journalières et le dernier cours disponible.',
    [fields(instrumentField(entries), periodField('1mo')), action('Calculer les repères')], execution);
  panel(target, 'Anomalies de marché',
    'Compare la dernière séance aux 20 séances précédentes. Un écart est signalé à partir de deux fois le volume moyen ou de trois écarts-types pour la variation du cours.',
    [instrumentChoices(entries, 1), fields(periodField('3mo')), action('Rechercher les écarts')], anomalies);
  panel(target, 'Rapport de simulation',
    'Prépare un rapport de test historique dans le format choisi.',
    [fields(instrumentField(entries), periodField('1y'), strategyField(), capitalField(),
      selectField('format', 'Format du rapport', [['csv', 'CSV'], ['pdf', 'PDF']], 'csv')),
    action('Préparer le rapport')], report);
}

export const renderExplorer = () => openView('explorer-content', drawExplorer);
export const renderAdvanced = () => openView('advanced-content', drawAdvanced);
