import { amount, isLeadershipTrade, normalize, rankParticipants } from './analysis.mjs';
import { executionDateAtypical, mergeDisclosures, publishedWithin, withoutReplacedDuplicates } from './history.mjs';
import { companyFromHash, companyPath, createPanels } from './panels.js';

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
const feedDates = { FR: ['amf-publication', 'amf-check'], US: ['sec-publication', 'sec-check'] };
const zones = { FR: ['Europe/Paris', 'Paris'], US: ['America/New_York', 'NY'] };
const filingFormats = Object.fromEntries(Object.entries(zones).map(([market, [timeZone, city]]) => [market, {
  day: new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', timeZone }),
  time: new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone }),
  city,
}]));
const names = { P: 'Achat', S: 'Vente', A: 'Attribution', F: 'Retenue fiscale ou règlement', M: 'Exercice', G: 'Don', D: 'Cession à l’émetteur', C: 'Conversion', J: 'Autre opération', subscription: 'Souscription' };
const archiveEntries = /* ARCHIVE_DATA */;
const feeds = { FR: [], US: archiveEntries };
const histories = { FR: [], US: [] };
const historyStatus = { FR: 'pending', US: 'pending' };
const historyCheckedAt = {};
const historyRefresh = {};
const mergedHistory = {};
const responseTags = new Map();
const feedProgress = { FR: false, US: false };
const feedStatus = { FR: 'Connexion', US: 'Connexion' };
const checkFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
const refreshButtons = ['refresh', 'analysis-refresh', 'ideas-refresh', 'watch-refresh'];
const deferredRenders = new Map();
let feedLimit = 20;
let kind = 'all';
let pending = false;
let followupTimer;
let lastPrimaryView = 'transactions';
let ideasModule;
let fundsModule;

function node(tag, value, className) {
  const element = document.createElement(tag);
  element.textContent = value;
  if (className) element.className = className;
  return element;
}

function updateText(id, value) {
  const element = $(id);
  if (element.textContent !== value) element.textContent = value;
}

function renderWhenUnfocused(selector, renderView) {
  if (document.activeElement?.closest(selector)) deferredRenders.set(selector, renderView);
  else {
    deferredRenders.delete(selector);
    renderView();
  }
}

document.addEventListener('focusout', () => {
  if (deferredRenders.size) setTimeout(() => {
    for (const [selector, renderView] of deferredRenders) {
      if (!document.activeElement?.closest(selector)) renderWhenUnfocused(selector, renderView);
    }
  }, 0);
});

function tableRow(row) {
  const tr = document.createElement('tr');
  const isAmf = row.market === 'FR';
  const format = filingFormats[isAmf ? 'FR' : 'US'];
  const timestamp = new Date(row.published);
  const published = node('td', format.day.format(timestamp));
  if (!row.approximateTime) published.append(node('small', format.time.format(timestamp) + ' ' + format.city));
  const issuer = document.createElement('td');
  const company = node('a', isAmf ? row.issuer : row.ticker || row.issuer, 'issuer-link' + (isAmf ? '' : ' ticker'));
  company.href = companyPath(isAmf ? 'FR' : 'US', row.issuer, row.isin);
  company.setAttribute('aria-label', 'Fiche société ' + row.issuer);
  if (isAmf) issuer.append(company, node('small', row.accession));
  else issuer.append(company, node('small', row.issuer));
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
  if (row.correction || row.form === '4/A') operation.append(node('small', 'Dépôt rectificatif'));
  const quantity = node('td', row.shares === null ? '—' : count.format(row.shares), 'number');
  const total = amount(row);
  const estimate = node('td', total === null ? '—' : formatCurrency(total, row.currency), 'number');
  if (row.price !== null && row.currency) estimate.title = count.format(row.price) + ' ' + row.currency + ' par titre';
  const execution = node('td', row.date ? date.format(new Date(row.date + 'T12:00:00Z')) : '—');
  if (executionDateAtypical(row)) execution.append(node('small', 'Date déclarée à vérifier'));
  const source = document.createElement('td');
  const link = node('a', isAmf ? 'Fiche AMF' : 'Form ' + row.form, 'source');
  link.href = row.source;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.setAttribute('aria-label', isAmf ? 'Fiche AMF ' + row.accession + ' pour ' + row.issuer : 'Dépôt SEC de ' + row.owner + ' pour ' + row.issuer);
  source.append(link);
  for (const [cell, key, label] of [
    [published, 'publication', 'Publication'], [issuer, 'issuer'], [owner, 'owner'],
    [operation, 'operation'], [quantity, 'quantity', 'Quantité'], [estimate, 'amount', 'Montant estimé'],
    [execution, 'execution', 'Date d’exécution'], [source, 'source'],
  ]) {
    cell.dataset.cell = key;
    if (label) cell.dataset.label = label;
  }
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
  const activeFilters = Number($('leadership').checked) + Number(!isFrance && $('owner').value !== 'all');
  $('filters-label').textContent = 'Plus de filtres' + (activeFilters ? ' · ' + activeFilters + ' actif' + (activeFilters > 1 ? 's' : '') : '');
  $('deposits').textContent = count.format(new Set(filtered.map(row => row.accession)).size);
  $('buys').textContent = count.format(filtered.filter(row => row.code === 'P' && isLeadershipTrade(row)).length);
  $('sales').textContent = count.format(filtered.filter(row => row.code === 'S' && isLeadershipTrade(row)).length);
  $('major').textContent = count.format(new Set(filtered.filter(row => row.major).map(row => row.owner)).size);
  const visible = filtered.slice(0, feedLimit);
  const resultCount = count.format(visible.length) + ' sur ' + count.format(filtered.length);
  const countLabel = filtered.some(row => row.code === 'notice') ? ' lignes' : ' opérations';
  updateText('count', 'Affichage de ' + resultCount + countLabel);
  $('feed-more').hidden = visible.length >= filtered.length;
  if (filtered.length) {
    $('rows').replaceChildren(...visible.map(tableRow));
  } else {
    const row = document.createElement('tr');
    const loading = market === 'all' ? Object.values(feedStatus).some(status => status === 'Connexion') : feedStatus[market] === 'Connexion';
    const cell = node('td', loading ? 'Chargement des derniers dépôts…' : !entries.length ? 'Aucun dépôt disponible pour le moment.' : 'Aucune opération pour ces critères.', 'empty');
    cell.colSpan = 8;
    row.append(cell);
    $('rows').replaceChildren(row);
  }
}

function operationCount(operations) {
  return count.format(operations) + (operations === 1 ? ' opération' : ' opérations');
}

function rankList(entries, currency, market) {
  const list = node('ol', '', 'analysis-list');
  const max = entries[0].value;
  for (const entry of entries.slice(0, 5)) {
    const item = node('li', '');
    const heading = node('div', '', 'rank-row');
    const score = currency ? formatCurrency(entry.value, currency) : operationCount(entry.operations);
    heading.append(node('strong', entry.owner), node('span', score));
    const meta = [];
    if (currency) meta.push(operationCount(entry.operations));
    else for (const [unit, value] of entry.amounts) meta.push(formatCurrency(value, unit));
    if (entry.plans) meta.push(count.format(entry.plans) + (entry.plans === 1 ? ' liée à un plan' : ' liées à des plans'));
    const bar = node('div', '', 'rank-bar');
    bar.setAttribute('aria-hidden', 'true');
    const fill = node('span', '');
    fill.style.width = (max > 0 ? 100 * entry.value / max : 0) + '%';
    bar.append(fill);
    const subtitle = node('small', '', 'rank-subtitle');
    const company = node('a', entry.issuer, 'issuer-link');
    company.href = companyPath(market, entry.issuer);
    subtitle.append(company);
    if (meta.length) subtitle.append(' · ' + meta.join(' · '));
    item.append(heading, subtitle, bar);
    list.append(item);
  }
  return list;
}

function renderRank(side, metric, groups, trades, market) {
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
      target.append(node('h3', currency), rankList(entries.filter(entry => entry.currency === currency), currency, market));
    }
  } else {
    target.append(rankList(entries, null, market));
  }
}

function renderAnalysis() {
  const market = $('analysis-market').value;
  const metric = $('analysis-metric').value;
  const days = Number($('analysis-days').value);
  const rows = publishedWithin(getHistoryRows(market), days);
  const trades = rows.filter(isLeadershipTrade);
  const groups = rankParticipants(trades, metric);
  const formatter = filingFormats[market].day;
  const publicationDates = rows.map(row => Date.parse(row.published));
  const earliest = publicationDates.length ? formatter.format(Math.min(...publicationDates)) : '';
  const latest = publicationDates.length ? formatter.format(Math.max(...publicationDates)) : '';
  const period = earliest ? ' · ' + (earliest === latest ? 'Publications du ' + latest : 'Publications du ' + earliest + ' au ' + latest) : '';
  const coverage = historyStatus[market] === 'pending' ? 'Récupération de l’historique'
    : historyStatus[market] === 'failed' ? 'Historique indisponible · dépôts du fil uniquement'
      : historyStatus[market] === 'cached' ? 'Dernier historique reçu · couverture partielle' : 'Historique partiel';
  const status = feedLabels[market] + ' · ' + coverage + period;
  const withValue = metric === 'value' ? ' · ' + operationCount(trades.filter(row => amount(row) !== null).length) + ' avec montant' : '';
  updateText('analysis-meta', status + ' · ' + count.format(new Set(rows.map(row => row.accession)).size) + ' dépôts comptabilisés' + withValue);
  renderRank('P', metric, groups, trades, market);
  renderRank('S', metric, groups, trades, market);
}

function getHistoryRows(market) {
  const current = mergedHistory[market];
  if (current?.live === feeds[market] && current.history === histories[market]) return current.rows;
  const live = feeds[market].map(row => row.market ? row : { ...row, market });
  const rows = withoutReplacedDuplicates(mergeDisclosures(histories[market], live));
  mergedHistory[market] = { live: feeds[market], history: histories[market], rows };
  return rows;
}

async function requestJson(path, timeout) {
  const tag = responseTags.get(path);
  const headers = tag ? { 'If-None-Match': tag } : {};
  const response = await fetch(path, { headers, cache: 'no-store', signal: AbortSignal.timeout(timeout) });
  if (response.status === 304) return { changed: false, checkedAt: response.headers.get('X-Vigie-Checked-At') };
  if (!response.ok) throw new Error('Données indisponibles');
  const data = await response.json();
  if (!Array.isArray(data.rows)) throw new Error('Données indisponibles');
  const newTag = response.headers.get('ETag');
  if (newTag) responseTags.set(path, newTag);
  return { changed: true, checkedAt: data.checkedAt, data };
}

function historyMarkets() {
  if (location.hash === '#suivi' || location.hash === '#idees' || panels.hasWatches()) return ['FR', 'US'];
  if (location.hash === '#analyse') return [$('analysis-market').value];
  const company = companyFromHash(location.hash);
  return company ? [company.market] : !$('accueil').hidden ? ['FR'] : [];
}

function refreshVisibleViews(feedChanged = false) {
  if (feedChanged && !$('transaction-view').hidden) renderWhenUnfocused('#rows, #feed-more', render);
  if (!$('analyse').hidden) renderWhenUnfocused('#analysis-buy, #analysis-sale', renderAnalysis);
  if (!$('idees').hidden) renderWhenUnfocused('#ideas-overview, #ideas-candidates', updateIdeas);
  if (!$('accueil').hidden) renderWhenUnfocused('#home-results', updateHome);
  renderWhenUnfocused('#company-rows, #company-more, #watch-results, #watch-alerts, #watch-read', panels.render);
}

function refreshHistory(force = false) {
  if (location.protocol === 'file:') return;
  return Promise.all(historyMarkets().map(market => {
    if (!force && Date.now() - (historyCheckedAt[market] ?? 0) < 120000) return;
    historyRefresh[market] ??= (async () => {
      try {
        const { changed, data } = await requestJson('/api/history/' + market.toLowerCase(), 12000);
        if (changed) histories[market] = data.rows;
        historyStatus[market] = 'ready';
      } catch {
        historyStatus[market] = histories[market].length ? 'cached' : 'failed';
      }
    })().finally(() => {
      historyCheckedAt[market] = Date.now();
      delete historyRefresh[market];
      refreshVisibleViews();
    });
    return historyRefresh[market];
  }));
}

function focusContent(target, scrollTarget = target) {
  target.focus({ preventScroll: true });
  scrollTarget.scrollIntoView();
}

function showView(focusHeading = false) {
  deferredRenders.clear();
  const analysis = location.hash === '#analyse';
  const ideas = location.hash === '#idees';
  const funds = location.hash === '#fonds';
  const explorer = location.hash === '#explorer';
  const advanced = location.hash === '#outils';
  const watch = location.hash === '#suivi';
  const company = companyFromHash(location.hash);
  const transactions = location.hash === '#transactions' || location.hash === '#sources';
  const home = !transactions && !analysis && !ideas && !funds && !explorer && !advanced && !watch && !company;
  if (!company) lastPrimaryView = home ? 'accueil' : analysis ? 'analyse' : ideas ? 'idees' : watch ? 'suivi' : 'transactions';
  if (company) {
    $('company-back').href = '#' + lastPrimaryView;
    $('company-back').textContent = { accueil: 'Retour à l’accueil', analyse: 'Retour à l’analyse', idees: 'Retour aux idées d’achat', suivi: 'Retour à mon suivi', transactions: 'Retour aux transactions' }[lastPrimaryView];
  }
  $('hero').hidden = !transactions;
  $('transaction-view').hidden = !transactions;
  $('accueil').hidden = !home;
  $('analyse').hidden = !analysis;
  $('idees').hidden = !ideas;
  $('fonds').hidden = !funds;
  $('explorer').hidden = !explorer;
  $('outils').hidden = !advanced;
  $('societe').hidden = !company;
  $('suivi').hidden = !watch;
  for (const [id, active] of [['home-nav', home], ['transactions-nav', transactions], ['analysis-nav', analysis], ['ideas-nav', ideas], ['funds-nav', funds], ['explorer-nav', explorer], ['advanced-nav', advanced], ['watch-nav', watch]]) {
    if (active) $(id).setAttribute('aria-current', 'page');
    else $(id).removeAttribute('aria-current');
  }
  panels.setCompany(company);
  panels.render(true);
  if (transactions) render();
  if (home || analysis || ideas || watch || company || panels.hasWatches()) refreshHistory();
  if (home) updateHome();
  if (analysis) renderAnalysis();
  if (ideas) updateIdeas();
  if (funds) updateFunds();
  if (explorer || advanced) {
    import('./unified-tools-panel.js').then(module => {
      if (explorer && !$('explorer').hidden) return module.renderExplorer();
      if (advanced && !$('outils').hidden) return module.renderAdvanced();
    }).catch(() => updateText(explorer ? 'explorer-content' : 'advanced-content', 'Outils temporairement indisponibles.'));
  }
  if (watch) import('./integrated-portfolio.js').then(module => {
    if (!$('suivi').hidden) return module.renderIntegratedPortfolio();
  }).catch(() => updateText('integrated-portfolio', 'Portefeuille temporairement indisponible.'));
  if (focusHeading) {
    if (home) focusContent($('home-title'), $('accueil'));
    else if (analysis) focusContent($('analysis-title'), $('analyse'));
    else if (ideas) focusContent($('ideas-title'), $('idees'));
    else if (funds) focusContent($('funds-title'), $('fonds'));
    else if (explorer) focusContent($('explorer-title'), $('explorer'));
    else if (advanced) focusContent($('advanced-title'), $('outils'));
    else if (watch) focusContent($('watch-title'), $('suivi'));
    else if (company) focusContent($('company-title'), $('societe'));
    else if (location.hash === '#transactions') focusContent($('feed-title'), $('transactions'));
    else if (location.hash === '#sources') {
      $('sources').open = true;
      focusContent($('sources-heading'), $('sources'));
    } else focusContent($('transactions-title'), $('haut'));
  }
}

async function updateHome(force = false) {
  try {
    const { renderHome } = await import('./home-panel.js');
    if (!$('accueil').hidden) await renderHome(getHistoryRows('FR'), historyStatus.FR, force === true);
  } catch {
    updateText('home-status', 'Les signaux du jour sont temporairement indisponibles.');
  }
}

async function updateIdeas() {
  try {
    ideasModule ??= import('./ideas-panel.js');
    const { renderIdeas } = await ideasModule;
    if (!$('idees').hidden) await renderIdeas(getHistoryRows, formatCurrency, historyStatus);
  } catch {
    ideasModule = undefined;
    $('ideas-status').textContent = 'L’analyse est indisponible. Utilise Actualiser pour réessayer.';
  }
}

async function updateFunds() {
  try {
    fundsModule ??= import('./funds-panel.js');
    const { renderFunds } = await fundsModule;
    if (!$('fonds').hidden) await renderFunds();
  } catch {
    fundsModule = undefined;
    updateText('funds-status', 'Les positions sont indisponibles. Utilise Actualiser pour réessayer.');
  }
}

function setStatus(market, message, live = false) {
  feedStatus[market] = message;
  const nodeId = feedNodes[market];
  $(nodeId).dataset.live = String(live);
  updateText(nodeId + '-label', feedLabels[market] + ' · ' + message);
}

function updateSourceCheck(market, checkedAt) {
  const timestamp = Date.parse(checkedAt);
  if (Number.isFinite(timestamp)) updateText(feedDates[market][1], checkFormat.format(timestamp) + ' (heure locale)');
}

function updateSourcePublication(market) {
  let latest;
  for (const row of feeds[market]) {
    if (Number.isFinite(Date.parse(row.published)) && (!latest || Date.parse(row.published) > Date.parse(latest.published))) latest = row;
  }
  const format = filingFormats[market];
  const timestamp = latest && Date.parse(latest.published);
  const published = latest ? format.day.format(timestamp) +
    (latest.approximateTime ? '' : ', ' + format.time.format(timestamp) + ' (' + format.city + ')') : 'indisponible';
  updateText(feedDates[market][0], published);
}

async function updateMarket(market) {
  try {
    const { changed, data, checkedAt } = await requestJson('/api/transactions/' + market.toLowerCase(), 12000);
    updateSourceCheck(market, checkedAt);
    if (!changed) return false;
    feedProgress[market] = Boolean(data.refreshing);
    const rowsChanged = JSON.stringify(feeds[market]) !== JSON.stringify(data.rows);
    if (rowsChanged) {
      feeds[market] = data.rows;
      updateSourcePublication(market);
    }
    const partial = data.failures || data.incompleteDetails || data.pendingCount > 0 || data.coverageGap;
    const message = data.archive ? 'Archives' : data.stale && data.rows.length ? 'Dernier lot'
      : data.stale ? (data.refreshing ? 'Connexion' : 'Indisponible') : partial ? 'Données partielles' : 'Flux actif';
    setStatus(market, message, !data.archive && !data.stale && !partial);
    const details = [];
    if (data.pendingCount > 0) details.push(count.format(data.pendingCount) + (data.pendingCount === 1 ? ' dépôt en attente' : ' dépôts en attente'));
    if (data.coverageGap) details.push('Couverture du flux incomplète');
    updateText(feedNodes[market] + '-details', details.join(' · '));
    return rowsChanged;
  } catch {
    feedProgress[market] = false;
    setStatus(market, feeds[market].length ? 'Dernier lot' : 'Indisponible');
    return false;
  }
}

async function update(forceHistory = false, retries = 4) {
  if (pending) return;
  pending = true;
  for (const id of refreshButtons) $(id).setAttribute('aria-disabled', 'true');
  try {
    const firstCheck = Object.values(feedStatus).includes('Connexion');
    const changed = await Promise.all(['FR', 'US'].map(updateMarket));
    if (firstCheck || changed.some(Boolean)) refreshVisibleViews(true);
    await refreshHistory(forceHistory);
  } finally {
    pending = false;
    for (const id of refreshButtons) $(id).setAttribute('aria-disabled', 'false');
  }
  clearTimeout(followupTimer);
  if (retries > 0 && Object.values(feedProgress).some(Boolean) && !document.hidden) {
    followupTimer = setTimeout(() => { if (!document.hidden) update(false, retries - 1); }, 2500);
  }
}

function filterChanged() {
  feedLimit = 20;
  render();
}

tabs.forEach(button => button.addEventListener('click', () => {
  kind = button.dataset.kind;
  tabs.forEach(tab => tab.setAttribute('aria-pressed', String(tab === button)));
  filterChanged();
}));
$('query').addEventListener('input', filterChanged);
for (const id of ['market', 'leadership', 'owner', 'order']) $(id).addEventListener('change', filterChanged);
$('feed-more').addEventListener('click', () => { feedLimit += 20; render(); });
$('refresh').addEventListener('click', () => update());
$('home-refresh').addEventListener('click', () => update(true).then(() => updateHome(true)));
const panels = createPanels({ getRows: getHistoryRows, tableRow, formatCurrency, refresh: () => update(true) });
$('analysis-refresh').addEventListener('click', () => update(true));
$('analysis-market').addEventListener('change', () => { renderAnalysis(); refreshHistory(); });
$('analysis-metric').addEventListener('change', renderAnalysis);
$('analysis-days').addEventListener('change', renderAnalysis);
$('ideas-market').addEventListener('change', updateIdeas);
$('ideas-days').addEventListener('change', updateIdeas);
$('ideas-refresh').addEventListener('click', () => update(true));
$('funds-refresh').addEventListener('click', updateFunds);
window.addEventListener('hashchange', () => showView(true));
$('skip-link').addEventListener('click', event => {
  event.preventDefault();
  focusContent($('haut'));
});
document.querySelector('.mast').addEventListener('click', event => {
  const link = event.target.closest('a[href^="#"]');
  if (link?.hash === location.hash && !event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
    event.preventDefault();
    showView(true);
  }
});
for (const market of Object.keys(feeds)) updateSourcePublication(market);
if (location.protocol === 'file:') {
  setStatus('US', 'Archives');
  setStatus('FR', 'Disponible sur le site en ligne');
  historyStatus.FR = historyStatus.US = 'failed';
  $('refresh').hidden = true;
  $('home-refresh').hidden = true;
  $('analysis-refresh').hidden = true;
  $('ideas-refresh').hidden = true;
  $('funds-refresh').hidden = true;
  $('watch-refresh').hidden = true;
} else {
  update();
  setInterval(() => { if (!document.hidden) update(); }, 30_000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) update(); });
}
showView(Boolean(location.hash));
