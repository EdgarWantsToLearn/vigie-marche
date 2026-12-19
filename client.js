import { amount, isLeadershipTrade, normalize, rankParticipants } from './analysis.mjs';
import { executionDateAtypical, mergeDisclosures, publishedWithin, withoutReplacedDuplicates } from './history.mjs';
import { recordBetaEvent, startBetaMetrics } from './beta-client.js';
import { declarationFromHash, declarationFromSharePath, declarationPath, declarationShareUrl, declaredPlans } from './declaration.mjs';
import { declarationBrief } from './declaration-brief.mjs';
import { loadPeaEvidence, renderPeaEvidence } from './company-market-panel.js';
import { validIsin } from './isin.mjs';
import { companyFromHash, companyPath, createPanels } from './panels.js';
import { impactReturnTarget } from './impact-navigation.mjs';

const shared = declarationFromSharePath(location.pathname);
if (shared) history.replaceState(history.state, '', '/' + declarationPath(shared.market, shared.id));

const $ = id => document.getElementById(id);
const tabs = [...document.querySelectorAll('[data-kind]')];
const feedSelects = ['market', 'order', 'owner'];
const feedViewKey = 'vigie-marche:feed-view';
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
let impactReturn = null;
let ideasModule;
let fundsModule;
let declarationPeaController;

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

function operationLabel(row) {
  if (row.code === 'notice') return 'Consulter la déclaration';
  const action = names[row.code] ?? row.nature ?? 'Autre opération';
  return row.isShare && ['P', 'S'].includes(row.code) ? action + ' d’actions' : action;
}

function publicationParts(row) {
  const format = filingFormats[row.market === 'FR' ? 'FR' : 'US'];
  const timestamp = new Date(row.published);
  return [format.day.format(timestamp), row.approximateTime ? '' : format.time.format(timestamp) + ' ' + format.city];
}

function executionDate(row) {
  return row.date ? date.format(new Date(row.date + 'T12:00:00Z')) : '';
}

function tableRow(row) {
  const tr = document.createElement('tr');
  const isAmf = row.market === 'FR';
  const [day, time] = publicationParts(row);
  const published = node('td', day);
  if (time) published.append(node('small', time));
  const issuer = document.createElement('td');
  const company = node('a', isAmf ? row.issuer : row.ticker || row.issuer, 'issuer-link' + (isAmf ? '' : ' ticker'));
  company.href = companyPath(isAmf ? 'FR' : 'US', row.issuer, row.isin);
  company.setAttribute('aria-label', 'Fiche société ' + row.issuer);
  if (isAmf) issuer.append(company, node('small', row.accession));
  else issuer.append(company, node('small', row.issuer));
  const detail = node('a', 'Voir la déclaration', 'button primary-button declaration-link');
  detail.href = declarationPath(isAmf ? 'FR' : 'US', row.id);
  detail.setAttribute('aria-label', 'Voir la déclaration · ' + row.issuer + ' · ' + operationLabel(row));
  issuer.append(detail);
  const owner = node('td', row.owner || '—');
  if (row.role) owner.append(node('small', row.role + (row.officerTitle ? ' · ' + row.officerTitle : '')));
  const operation = document.createElement('td');
  const tone = { P: ' buy', S: ' sell' }[row.code] ?? '';
  operation.append(node('span', operationLabel(row), 'pill' + tone));
  for (const plan of declaredPlans(row)) operation.append(node('small', plan, 'plan-label'));
  if (row.correction || row.form === '4/A') operation.append(node('small', 'Dépôt rectificatif'));
  const quantity = node('td', row.shares === null ? '—' : count.format(row.shares), 'number');
  const total = amount(row);
  const estimate = node('td', total === null ? '—' : formatCurrency(total, row.currency), 'number');
  if (row.price !== null && row.currency) estimate.title = count.format(row.price) + ' ' + row.currency + ' par titre';
  const execution = node('td', executionDate(row) || '—');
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

function declarationStatus(message) {
  updateText('declaration-status', message);
  $('declaration-status').hidden = !message;
}

async function renderDeclarationPea(row, isFiling) {
  $('declaration-pea').hidden = isFiling;
  if (isFiling) return;

  const target = $('declaration-pea-status');
  const isin = typeof row.isin === 'string' && validIsin(row.isin) ? row.isin : null;
  updateText('declaration-isin', isin ?? 'Non renseigné');
  if (!isin) {
    target.textContent = 'Éligibilité au PEA non vérifiée faute d’ISIN dans les données du dépôt.';
    return;
  }

  target.textContent = 'Vérification de l’éligibilité au PEA…';
  const controller = new AbortController();
  declarationPeaController = controller;
  try {
    const evidence = await loadPeaEvidence(isin, controller.signal);
    if (!controller.signal.aborted) renderPeaEvidence(target, evidence);
  } catch {
    if (!controller.signal.aborted) target.textContent = 'Vérification PEA indisponible.';
  }
}

function renderDeclaration(reference, rows) {
  const row = rows[0];
  const isFiling = reference.id === reference.accession && row.code !== 'notice';
  updateText('declaration-title', row.issuer || 'Déclaration');
  declarationStatus(isFiling ? 'Choisis une opération de ce dépôt.' :
    row.code === 'notice' ? 'Les détails de cette opération sont à consulter dans le dépôt officiel.' : '');
  const total = amount(row);
  for (const [field, value] of Object.entries({
    operation: row.code === 'notice' ? '' : operationLabel(row),
    amount: total === null ? '' : formatCurrency(total, row.currency),
    owner: row.owner,
    role: [row.role, row.officerTitle].filter(Boolean).join(' · '),
    execution: [executionDate(row), executionDateAtypical(row) ? 'Date déclarée à vérifier' : ''].filter(Boolean).join(' · '),
    publication: publicationParts({ ...row, market: reference.market }).filter(Boolean).join(' · '),
  })) {
    const element = $('declaration-' + field);
    element.parentElement.hidden = isFiling && field !== 'publication';
    element.textContent = value || 'Non renseigné';
  }
  const plans = $('declaration-plans');
  plans.replaceChildren(...declaredPlans(row).map(plan => node('span', plan, 'plan-label')));
  plans.hidden = isFiling || !plans.childElementCount;
  $('declaration-company').href = companyPath(reference.market, row.issuer, isFiling ? null : row.isin);
  const brief = declarationBrief({ ...row, market: reference.market }, getHistoryRows(reference.market).concat(rows));
  updateText('declaration-brief-summary', brief.summary);
  updateText('declaration-brief-context', brief.context);
  updateText('declaration-brief-reading', brief.reading);
  updateText('declaration-brief-quality', brief.quality);
  $('declaration-brief').hidden = isFiling || row.code === 'notice';
  $('declaration-brief-impact').href = companyPath(reference.market, row.issuer, row.isin);
  $('declaration-brief-impact').hidden = brief.identityStatus !== 'usable';
  updateText('declaration-brief-impact-status', brief.identityStatus === 'usable'
    ? 'La fiche société calcule les rendements seulement si les cours du titre et de l’indice sont disponibles.'
    : 'Vigie Marché ne dispose pas encore d’une cotation vérifiée pour ce titre ; aucun rendement n’est calculé ici.');
  panels.setDeclarationCompany({ market: reference.market, issuer: row.issuer });
  renderDeclarationPea(row, isFiling);
  const link = $('declaration-source');
  link.href = row.source;
  link.textContent = reference.market === 'FR' ? 'Ouvrir le dépôt AMF' : 'Ouvrir le dépôt SEC';
  $('declaration-share').hidden = location.protocol === 'file:';
  $('declaration-share-url').value = declarationShareUrl(location.href, reference.market, reference.id);
  $('declaration-actions').hidden = false;
  $('declaration-card').hidden = false;
  if (reference.origin) recordBetaEvent('alert-' + reference.origin);

  if (isFiling) {
    const list = $('declaration-operations');
    list.replaceChildren(...rows.map(item => {
      const total = amount(item);
      const label = [operationLabel(item), executionDate(item), total === null ? '' : formatCurrency(total, item.currency)].filter(Boolean);
      const link = node('a', label.join(' · '), 'source');
      link.href = declarationPath(reference.market, item.id);
      const entry = document.createElement('li');
      entry.append(link);
      return entry;
    }));
    list.hidden = false;
  }
}

async function showDeclaration() {
  const hash = location.hash;
  const reference = declarationFromHash(hash);
  updateText('declaration-title', 'Déclaration');
  $('declaration-card').hidden = true;
  $('declaration-actions').hidden = true;
  $('declaration-operations').hidden = true;
  $('declaration-share-fallback').hidden = true;
  updateText('declaration-share-status', '');
  if (!reference) {
    declarationStatus('Ce lien de déclaration est invalide.');
    return;
  }

  const { market, accession, id } = reference;
  const byAccession = rows => rows.filter(row => row.accession === accession);
  const localRows = mergeDisclosures(byAccession(histories[market]), byAccession(feeds[market]));
  const matching = id === accession ? localRows : localRows.filter(row => row.id === id);
  if (matching.length && matching[0].code !== 'notice') {
    renderDeclaration(reference, matching);
    return;
  }

  declarationStatus('Recherche de la déclaration…');
  let unavailable = false;
  let rows = [];
  if (location.protocol !== 'file:') {
    try {
      const query = new URLSearchParams({ market, id });
      const response = await fetch('/api/declaration?' + query, { signal: AbortSignal.timeout(8000) });
      if (response.ok) ({ rows } = await response.json());
      else if (response.status !== 404) unavailable = true;
    } catch {
      unavailable = true;
    }
  }
  if (location.hash !== hash) return;
  if (rows.length || matching.length) renderDeclaration(reference, rows.length ? rows : matching);
  else declarationStatus(unavailable ? 'Déclaration momentanément indisponible. Réessaie dans un instant.' :
    'Cette opération est introuvable dans les déclarations disponibles.');
}

async function shareDeclaration() {
  const hash = location.hash;
  const input = $('declaration-share-url');
  try {
    await navigator.clipboard.writeText(input.value);
    recordBetaEvent('share');
    if (location.hash !== hash) return;
    $('declaration-share-fallback').hidden = true;
    const local = ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);
    updateText('declaration-share-status', local ? 'Lien copié. Il fonctionne sur cet ordinateur.' : 'Lien copié.');
  } catch {
    if (location.hash !== hash) return;
    $('declaration-share-fallback').hidden = false;
    updateText('declaration-share-status', 'Copie le lien sélectionné ci-dessous.');
    input.focus();
    input.select();
  }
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
  const order = $('order');
  updateText('order-help', order.selectedOptions[0].dataset.help);
  if (order.value === 'amount') filtered.sort((a, b) => {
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
  if (!$('accueil').hidden) renderWhenUnfocused('#home-results, #home-more', updateHome);
  if (!$('declaration').hidden) showDeclaration();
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
  declarationPeaController?.abort();
  const analysis = location.hash === '#analyse';
  const ideas = location.hash === '#idees';
  const funds = location.hash === '#fonds';
  const explorer = location.hash === '#explorer';
  const advanced = location.hash === '#outils';
  const watch = location.hash === '#suivi';
  const company = companyFromHash(location.hash);
  const restoreImpact = company && impactReturn?.companyHash === location.hash ? impactReturn : null;
  if (restoreImpact) {
    $('company-days').value = restoreImpact.days;
    $('company-kind').value = restoreImpact.kind;
  }
  const declaration = location.hash === '#declaration' || location.hash.startsWith('#declaration/');
  const sources = location.hash === '#sources';
  const transactions = location.hash === '#transactions' || sources;
  const home = !transactions && !analysis && !ideas && !funds && !explorer && !advanced && !watch && !company && !declaration;
  if (!company && !declaration) lastPrimaryView = home ? 'accueil' : analysis ? 'analyse' : ideas ? 'idees' : watch ? 'suivi' : 'transactions';
  if (company) {
    $('company-back').href = '#' + lastPrimaryView;
    $('company-back').textContent = { accueil: 'Retour à l’accueil', analyse: 'Retour à l’analyse', idees: 'Retour aux idées d’achat', suivi: 'Retour à mon suivi', transactions: 'Retour aux transactions' }[lastPrimaryView];
  }
  $('transaction-view').hidden = !transactions;
  $('sources').hidden = !transactions;
  $('accueil').hidden = !home;
  $('analyse').hidden = !analysis;
  $('idees').hidden = !ideas;
  $('fonds').hidden = !funds;
  $('explorer').hidden = !explorer;
  $('outils').hidden = !advanced;
  $('societe').hidden = !company;
  $('declaration').hidden = !declaration;
  $('suivi').hidden = !watch;
  for (const [id, active] of [['home-nav', home], ['transactions-nav', transactions && !sources], ['analysis-nav', analysis], ['ideas-nav', ideas], ['funds-nav', funds], ['explorer-nav', explorer], ['advanced-nav', advanced], ['watch-nav', watch], ['source-nav', sources]]) {
    if (active) $(id).setAttribute('aria-current', 'page');
    else $(id).removeAttribute('aria-current');
  }
  $('nav-more').open = false;
  panels.setCompany(company);
  panels.setDeclarationCompany(null);
  panels.render(true);
  if (transactions) render();
  if (declaration) {
    const saved = history.state?.declarationReturn;
    const viaAlert = declarationFromHash(location.hash)?.origin;
    const previous = ['accueil', 'suivi'].includes(lastPrimaryView) ? lastPrimaryView : 'transactions';
    const savedView = viaAlert ? 'suivi' : saved?.hash === location.hash ? saved.view : previous;
    const target = impactReturnTarget(impactReturn, location.hash, savedView, previous);
    if (saved?.hash !== location.hash) {
      history.replaceState({ ...history.state, declarationReturn: { hash: location.hash, view: savedView } }, '');
    }
    $('declaration-back').href = target.href;
    updateText('declaration-back', target.label);
    showDeclaration();
  }
  if (home || analysis || ideas || watch || company || declaration || panels.hasWatches()) refreshHistory();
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
  if (restoreImpact) {
    requestAnimationFrame(() => window.scrollTo(0, restoreImpact.scrollY));
    impactReturn = null;
  }
  if (focusHeading && !restoreImpact) {
    if (home) focusContent($('home-title'), $('accueil'));
    else if (analysis) focusContent($('analysis-title'), $('analyse'));
    else if (ideas) focusContent($('ideas-title'), $('idees'));
    else if (funds) focusContent($('funds-title'), $('fonds'));
    else if (explorer) focusContent($('explorer-title'), $('explorer'));
    else if (advanced) focusContent($('advanced-title'), $('outils'));
    else if (watch) focusContent($('watch-title'), $('suivi'));
    else if (company?.section === 'cotation') focusContent($('company-market-title'));
    else if (company) focusContent($('company-title'), $('societe'));
    else if (declaration) focusContent($('declaration-title'), $('declaration'));
    else if (sources) {
      $('sources').open = true;
      focusContent($('sources-heading'), $('sources'));
    } else focusContent($('feed-title'), $('transactions'));
  }
}

async function updateHome(force = false) {
  try {
    const { renderHome } = await import('./home-panel.js');
    if (!$('accueil').hidden) await renderHome(getHistoryRows('FR'), historyStatus.FR, force === true, getHistoryRows);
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

function setFeedKind(value) {
  kind = value;
  for (const tab of tabs) tab.setAttribute('aria-pressed', String(tab.dataset.kind === kind));
}

function rememberFeedView() {
  const selected = Object.fromEntries(feedSelects.map(id => [id, $(id).value]));
  try {
    sessionStorage.setItem(feedViewKey, JSON.stringify({
      ...selected, kind, query: $('query').value, leadership: $('leadership').checked,
      expanded: $('extra-filters').open, limit: feedLimit,
    }));
  } catch { /* The current page still keeps its controls. */ }
}

function restoreFeedView() {
  let saved;
  try {
    saved = JSON.parse(sessionStorage.getItem(feedViewKey));
  } catch {
    return;
  }
  if (!saved) return;
  for (const id of feedSelects) {
    const select = $(id);
    if ([...select.options].some(option => option.value === saved[id])) select.value = saved[id];
  }
  if (tabs.some(tab => tab.dataset.kind === saved.kind)) setFeedKind(saved.kind);
  if (typeof saved.query === 'string') $('query').value = saved.query;
  $('leadership').checked = saved.leadership === true;
  $('extra-filters').open = saved.expanded === true;
  if (Number.isSafeInteger(saved.limit) && saved.limit >= 20) feedLimit = saved.limit;
}

function filterChanged() {
  feedLimit = 20;
  rememberFeedView();
  render();
}

restoreFeedView();
tabs.forEach(button => button.addEventListener('click', () => {
  setFeedKind(button.dataset.kind);
  filterChanged();
}));
$('query').addEventListener('input', filterChanged);
for (const id of [...feedSelects, 'leadership']) $(id).addEventListener('change', filterChanged);
$('extra-filters').addEventListener('toggle', rememberFeedView);
$('feed-more').addEventListener('click', () => {
  feedLimit += 20;
  rememberFeedView();
  render();
});
$('refresh').addEventListener('click', () => update());
$('declaration-share').addEventListener('click', shareDeclaration);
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
document.getElementById('company-impact-rows').addEventListener('click', event => {
  const link = event.target.closest('a[href^="#declaration/"]');
  if (!link) return;
  impactReturn = {
    companyHash: location.hash,
    declarationHash: link.hash,
    scrollY: window.scrollY,
    days: $('company-days').value,
    kind: $('company-kind').value,
  };
});
$('skip-link').addEventListener('click', event => {
  event.preventDefault();
  focusContent($('haut'));
});
const moreNav = $('nav-more');
document.addEventListener('click', event => {
  if (moreNav.open && !moreNav.contains(event.target)) moreNav.open = false;
});
moreNav.addEventListener('keydown', event => {
  if (event.key === 'Escape' && moreNav.open) {
    moreNav.open = false;
    moreNav.querySelector('summary').focus();
  }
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
startBetaMetrics();
