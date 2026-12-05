import { amount, isLeadershipTrade, normalize, rankParticipants } from './analysis.mjs';

const $ = id => document.getElementById(id);
const tabs = [...document.querySelectorAll('[data-kind]')];
const count = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 4 });
const monetary = new Map();
function formatCurrency(value, currency) {
  if (!monetary.has(currency)) monetary.set(currency, new Intl.NumberFormat('fr-FR', { style: 'currency', currency, maximumFractionDigits: 2 }));
  return monetary.get(currency).format(value);
}
const date = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const feedLabels = { FR: 'AMF', US: 'SEC' };
const feedNodes = { FR: 'amf-state', US: 'state' };
const zones = { FR: ['Europe/Paris', 'Paris'], US: ['America/New_York', 'NY'] };
const filingFormats = Object.fromEntries(Object.entries(zones).map(([market, [timeZone, city]]) => [market, {
  day: new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', timeZone }),
  time: new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone }),
  city,
}]));
const names = { P: 'Achat', S: 'Vente', A: 'Attribution', F: 'Retenue fiscale ou règlement', M: 'Exercice', G: 'Don', D: 'Cession à l’émetteur', C: 'Conversion', J: 'Autre opération', subscription: 'Souscription' };
const archiveEntries = /* ARCHIVE_DATA */;
const feeds = { FR: [], US: archiveEntries };
const feedStatus = { FR: 'Connexion', US: 'Archives · Connexion en cours' };
let kind = 'all';
let pending = false;

function node(tag, value, className) {
  const element = document.createElement(tag);
  element.textContent = value;
  if (className) element.className = className;
  return element;
}

function tableRow(row) {
  const tr = document.createElement('tr');
  const isAmf = row.market === 'FR';
  const format = filingFormats[isAmf ? 'FR' : 'US'];
  const timestamp = new Date(row.published);
  const published = node('td', format.day.format(timestamp));
  published.append(node('small', format.time.format(timestamp) + ' ' + format.city));
  const issuer = document.createElement('td');
  if (isAmf) issuer.append(node('strong', row.issuer), node('small', row.accession));
  else issuer.append(node('strong', row.ticker || '—', 'ticker'), node('small', row.issuer));
  const owner = node('td', row.owner || '—');
  if (row.role) owner.append(node('small', row.role + (row.officerTitle ? ' · ' + row.officerTitle : '')));
  const operation = document.createElement('td');
  const tone = { P: ' buy', S: ' sell' }[row.code] ?? '';
  let action = names[row.code] ?? row.nature ?? 'Autre opération';
  if (row.code === 'notice') action = 'Consulter la déclaration';
  else if (row.isShare && ['P', 'S'].includes(row.code)) action += ' d’actions';
  operation.append(node('span', action, 'pill' + tone));
  if (row.planned) operation.append(node('small', 'Plan 10b5-1 indiqué au dépôt'));
  if (row.equityPlan) operation.append(node('small', 'Lié à un plan d’actions'));
  const quantity = node('td', row.shares === null ? '—' : count.format(row.shares), 'number');
  const total = amount(row);
  const estimate = node('td', total === null ? '—' : formatCurrency(total, row.currency), 'number');
  if (row.price !== null && row.currency) estimate.title = count.format(row.price) + ' ' + row.currency + ' par titre';
  const execution = node('td', row.date ? date.format(new Date(row.date + 'T12:00:00Z')) : '—');
  const source = document.createElement('td');
  const link = node('a', isAmf ? 'Fiche AMF' : 'Form ' + row.form, 'source');
  link.href = row.source;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.setAttribute('aria-label', isAmf ? 'Fiche AMF ' + row.accession + ' pour ' + row.issuer : 'Dépôt SEC de ' + row.owner + ' pour ' + row.issuer);
  source.append(link);
  tr.append(published, issuer, owner, operation, quantity, estimate, execution, source);
  return tr;
}

function render() {
  const market = $('market').value;
  const isFrance = market === 'FR';
  $('owner-filter').hidden = isFrance;
  $('major-stat').hidden = isFrance;
  const entries = market === 'all' ? [...feeds.FR, ...feeds.US] : feeds[market];
  const query = normalize($('query').value.trim());
  const filtered = entries.filter(row => {
    const matchesKind = kind === 'all' || row.code === kind || (kind === 'other' && !['P', 'S', 'notice'].includes(row.code));
    const matchesOwner = isFrance || $('owner').value === 'all' || row.major;
    const matchesLeadership = !$('leadership').checked || isLeadershipTrade(row);
    return matchesKind && matchesOwner && matchesLeadership && normalize([row.ticker, row.issuer, row.owner, row.accession, row.role].join(' ')).includes(query);
  });
  const newestFirst = (a, b) => Date.parse(b.published) - Date.parse(a.published);
  if ($('order').value === 'amount') filtered.sort((a, b) => {
    const first = amount(a), second = amount(b);
    if (first === null || second === null) return ((second ?? -1) - (first ?? -1)) || newestFirst(a, b);
    return a.currency.localeCompare(b.currency) || second - first || newestFirst(a, b);
  });
  else filtered.sort(newestFirst);
  $('deposits').textContent = count.format(new Set(filtered.map(row => row.accession)).size);
  $('buys').textContent = count.format(filtered.filter(row => row.code === 'P' && isLeadershipTrade(row)).length);
  $('sales').textContent = count.format(filtered.filter(row => row.code === 'S' && isLeadershipTrade(row)).length);
  $('major').textContent = count.format(new Set(filtered.filter(row => row.major).map(row => row.owner)).size);
  $('count').textContent = count.format(filtered.length) + ' / ' + count.format(entries.length) + ' entrées';
  if (filtered.length) {
    $('rows').replaceChildren(...filtered.map(tableRow));
  } else {
    const row = document.createElement('tr');
    const cell = node('td', !entries.length && isFrance ? 'Aucune déclaration AMF disponible pour le moment.' : 'Aucune entrée pour ces critères.', 'empty');
    cell.colSpan = 8;
    row.append(cell);
    $('rows').replaceChildren(row);
  }
}

function operationCount(operations) {
  return count.format(operations) + (operations === 1 ? ' opération' : ' opérations');
}

function rankList(entries, currency) {
  const list = node('ol', '', 'analysis-list');
  const max = entries[0].value;
  for (const entry of entries.slice(0, 5)) {
    const item = node('li', '');
    const heading = node('div', '', 'rank-row');
    const score = currency ? formatCurrency(entry.value, currency) : operationCount(entry.operations);
    heading.append(node('strong', entry.owner), node('span', score));
    const meta = [entry.issuer];
    if (currency) meta.push(operationCount(entry.operations));
    else for (const [unit, value] of entry.amounts) meta.push(formatCurrency(value, unit));
    if (entry.plans) meta.push(count.format(entry.plans) + (entry.plans === 1 ? ' liée à un plan' : ' liées à des plans'));
    const bar = node('div', '', 'rank-bar');
    bar.setAttribute('aria-hidden', 'true');
    const fill = node('span', '');
    fill.style.width = (max > 0 ? 100 * entry.value / max : 0) + '%';
    bar.append(fill);
    item.append(heading, node('small', meta.join(' · '), 'rank-subtitle'), bar);
    list.append(item);
  }
  return list;
}

function renderRank(side, metric, groups, trades) {
  const sideName = side === 'P' ? 'buy' : 'sale';
  const target = $('analysis-' + sideName);
  $('analysis-' + sideName + '-total').textContent = operationCount(trades.filter(row => row.code === side).length);
  const entries = groups.filter(group => group.side === side);
  target.replaceChildren();
  if (!entries.length) {
    target.append(node('p', metric === 'value' ? 'Aucun montant exploitable dans les dépôts chargés.' : 'Aucune opération identifiée dans les dépôts chargés.', 'analysis-empty'));
  } else if (metric === 'value') {
    const currencies = [...new Set(entries.map(entry => entry.currency))].sort();
    for (const currency of currencies) {
      target.append(node('h4', currency), rankList(entries.filter(entry => entry.currency === currency), currency));
    }
  } else {
    target.append(rankList(entries, null));
  }
}

function renderAnalysis() {
  const market = $('analysis-market').value;
  const metric = $('analysis-metric').value;
  const rows = feeds[market];
  const trades = rows.filter(isLeadershipTrade);
  const groups = rankParticipants(trades, metric);
  const formatter = filingFormats[market].day;
  const publicationDates = rows.map(row => Date.parse(row.published));
  const earliest = publicationDates.length ? formatter.format(Math.min(...publicationDates)) : '';
  const latest = publicationDates.length ? formatter.format(Math.max(...publicationDates)) : '';
  const period = earliest ? ' · ' + (earliest === latest ? 'Publications du ' + latest : 'Publications du ' + earliest + ' au ' + latest) : '';
  const status = feedLabels[market] + ' · ' + feedStatus[market] + period;
  const withValue = metric === 'value' ? ' · ' + operationCount(trades.filter(row => amount(row) !== null).length) + ' avec montant' : '';
  $('analysis-meta').textContent = status + ' · ' + count.format(new Set(rows.map(row => row.accession)).size) + ' dépôts affichés' + withValue;
  renderRank('P', metric, groups, trades);
  renderRank('S', metric, groups, trades);
}

function showView() {
  const analysis = location.hash === '#analyse';
  $('transaction-view').hidden = analysis;
  $('analyse').hidden = !analysis;
  for (const [id, active] of [['transactions-nav', !analysis], ['analysis-nav', analysis]]) {
    if (active) $(id).setAttribute('aria-current', 'page');
    else $(id).removeAttribute('aria-current');
  }
  if (analysis) {
    renderAnalysis();
    $('analyse').scrollIntoView();
  } else if (location.hash === '#transactions') {
    $('transactions').scrollIntoView();
  }
}

function setStatus(market, message, live = false) {
  feedStatus[market] = message;
  const nodeId = feedNodes[market];
  $(nodeId).dataset.live = String(live);
  $(nodeId + '-label').textContent = feedLabels[market] + ' · ' + message;
}

async function updateMarket(market) {
  try {
    const result = await fetch('/api/transactions/' + market.toLowerCase(), { cache: 'no-store', signal: AbortSignal.timeout(25000) });
    if (!result.ok) throw new Error('Flux indisponible');
    const data = await result.json();
    if (!Array.isArray(data.rows)) throw new Error('Flux indisponible');
    feeds[market] = data.rows;
    const live = !data.archive && !data.stale && !data.failures;
    setStatus(market, data.archive ? 'Archives' : data.stale ? 'Dernier lot reçu' : data.failures ? 'Flux partiel' : 'Flux actif', live);
  } catch {
    setStatus(market, 'Flux indisponible');
  } finally {
    render();
    if (!$('analyse').hidden) renderAnalysis();
  }
}

async function update() {
  if (pending) return;
  pending = true;
  $('refresh').disabled = true;
  $('analysis-refresh').disabled = true;
  try {
    await Promise.all(['FR', 'US'].map(updateMarket));
    $('recency').textContent = 'Vérification à ' + new Date().toLocaleTimeString('fr-FR') + ' (heure locale)';
  } finally {
    pending = false;
    $('refresh').disabled = false;
    $('analysis-refresh').disabled = false;
  }
}

tabs.forEach(button => button.addEventListener('click', () => {
  kind = button.dataset.kind;
  tabs.forEach(tab => tab.setAttribute('aria-pressed', String(tab === button)));
  render();
}));
$('query').addEventListener('input', render);
$('market').addEventListener('change', render);
$('leadership').addEventListener('change', render);
$('owner').addEventListener('change', render);
$('order').addEventListener('change', render);
$('refresh').addEventListener('click', update);
$('analysis-refresh').addEventListener('click', update);
$('analysis-market').addEventListener('change', renderAnalysis);
$('analysis-metric').addEventListener('change', renderAnalysis);
window.addEventListener('hashchange', showView);
$('source-nav').addEventListener('click', () => { $('sources').open = true; });
render();
if (location.protocol === 'file:') {
  setStatus('US', 'Archives');
  setStatus('FR', 'Disponible sur le site en ligne');
  $('recency').textContent = 'Aperçu local · Dépôts d’archives vérifiés';
  $('refresh').hidden = true;
  $('analysis-refresh').hidden = true;
} else {
  $('recency').textContent = 'Connexion aux sources en cours';
  update();
  setInterval(() => { if (!document.hidden) update(); }, 30_000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) update(); });
}
showView();
