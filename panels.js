import { amount, isLeadershipTrade, normalize } from './analysis.mjs';
import { clusteredPurchases, companyKey, companyTrades, matchingAlerts, publishedWithin } from './history.mjs';
import { watchSnapshot, watchStorage } from './watch-export.mjs';
import { watchImportEvent } from './watch-import.mjs';
import { validIsin } from './isin.mjs';
import { companyInstrument, resolveInstrument } from './instrument-identity.mjs';
import { renderCompanyMarket } from './company-market-panel.js';

const $ = id => document.getElementById(id);
const make = (name, value, className) => Object.assign(document.createElement(name), { textContent: value, className: className ?? '' });
const labels = { FR: 'France · AMF', US: 'États-Unis · SEC' };
const displayDate = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium' });

export const companyPath = (market, issuer, isin) => '#societe/' + market + '/' + encodeURIComponent(issuer) +
  (market === 'FR' && typeof isin === 'string' && validIsin(isin) ? '/' + isin : '');

export function companyFromHash(hash) {
  const found = hash.match(/^#societe\/(FR|US)\/([^/]{1,600})(?:\/([A-Z]{2}[A-Z0-9]{9}\d))?$/);
  if (!found) return null;
  const [, market, issuer, isin] = found;
  if (isin && (market !== 'FR' || !validIsin(isin))) return null;
  try { return { market, issuer: decodeURIComponent(issuer), ...(isin && { isin }) }; }
  catch { return null; }
}

function companyAnchor(market, issuer) {
  return Object.assign(make('a', issuer, 'issuer-link'), { href: companyPath(market, issuer) });
}

function loadWatches() {
  try {
    const data = JSON.parse(localStorage.getItem(watchStorage) ?? '[]');
    return Array.isArray(data) ? data.filter(item => item && labels[item.market] && typeof item.issuer === 'string') : [];
  } catch { return []; }
}

function button(text, onClick, className = 'button') {
  const control = make('button', text, className);
  control.type = 'button';
  control.addEventListener('click', onClick);
  return control;
}

function field(name, control) {
  const label = make('label', '');
  label.append(make('span', name, 'sr'), control);
  return label;
}

function select(options, selected) {
  const control = document.createElement('select');
  for (const [value, label] of options) control.add(new Option(label, value, false, value === selected));
  return control;
}

export function createPanels({ getRows, tableRow, formatCurrency, refresh }) {
  let watches = loadWatches();
  let currentCompany = null;
  let companyLimit = 20;
  let watchAlerts = [];

  function watchFor(market, issuer) {
    return watches.find(watch => companyKey(watch.market, watch.issuer) === companyKey(market, issuer));
  }

  function persist() {
    try { localStorage.setItem(watchStorage, JSON.stringify(watches)); }
    catch { /* The list remains usable for the current page. */ }
  }

  function toggleWatch(market, issuer) {
    const existing = watchFor(market, issuer);
    if (existing) watches = watches.filter(watch => watch !== existing);
    else watches.push({ market, issuer, side: 'all', minimum: 0, currency: market === 'FR' ? 'EUR' : 'USD', since: Date.now(), seenIds: [] });
    persist();
    renderCurrent(true);
  }

  function companyStat(label, value) {
    const stat = make('div', '', 'stat');
    stat.append(make('small', label), make('strong', String(value)));
    return stat;
  }

  function renderCompany(company) {
    const { market, issuer, isin } = company;
    const days = Number($('company-days').value);
    const marketRows = getRows(market);
    const filings = companyTrades(marketRows, market, issuer);
    const identity = companyInstrument(marketRows, company);
    const scoped = isin ? filings.filter(row => row.isin === isin)
      : identity?.issuerCik ? filings.filter(row => resolveInstrument(row).instrument?.ticker === identity.ticker)
        : filings;
    const rows = publishedWithin(scoped, days);
    renderCompanyMarket(identity);
    const leadership = rows.filter(isLeadershipTrade);
    const buyers = clusteredPurchases(leadership);
    const planned = leadership.filter(row => row.planned || row.equityPlan).length;
    const corrections = new Set(rows.filter(row => row.correction || row.form === '4/A').map(row => row.accession));
    const following = Boolean(watchFor(market, issuer));
    $('company-title').textContent = issuer;
    $('company-follow').textContent = following ? 'Ne plus suivre' : 'Suivre cette société';
    $('company-follow').setAttribute('aria-pressed', String(following));
    const exact = isin ?? (identity?.issuerCik ? identity.ticker : '');
    $('company-meta').textContent = labels[market] + (exact ? ' · ' + exact : '') + ' · ' + new Set(rows.map(row => row.accession)).size +
      ' dépôts enregistrés · période basée sur la publication';
    $('company-cards').replaceChildren(companyStat('Achats d’actions', leadership.filter(row => row.code === 'P').length),
      companyStat('Ventes d’actions', leadership.filter(row => row.code === 'S').length),
      companyStat('Opérations liées à un plan', planned), companyStat('Dépôts rectificatifs', corrections.size));
    $('company-context').textContent = buyers > 1
      ? buyers + ' déclarants différents ont signalé un achat dans un même intervalle de 7 jours, selon les dates d’exécution.'
      : 'Les achats et ventes des dirigeants sont comptés ci-dessus. Les autres opérations restent visibles dans le tableau.';
    const body = $('company-rows');
    const visible = rows.slice(0, companyLimit);
    $('company-count').textContent = visible.length + ' / ' + rows.length + ' opérations';
    $('company-more').hidden = visible.length === rows.length;
    if (rows.length) body.replaceChildren(...visible.map(tableRow));
    else {
      const tr = make('tr', '');
      const td = make('td', 'Aucun dépôt enregistré pour cette société sur la période choisie.', 'empty');
      td.colSpan = 8;
      tr.append(td);
      body.replaceChildren(tr);
    }
  }

  function renderSearch() {
    const query = normalize($('watch-search').value.trim());
    const results = $('watch-results');
    results.replaceChildren();
    if (!query) return;
    const catalog = new Map();
    for (const market of Object.keys(labels)) {
      for (const row of getRows(market)) {
        if (!row.issuer || !normalize(row.issuer + ' ' + (row.ticker ?? '')).includes(query)) continue;
        const key = companyKey(market, row.issuer);
        if (!catalog.has(key)) catalog.set(key, { market, issuer: row.issuer });
      }
    }
    for (const { market, issuer } of [...catalog.values()].slice(0, 6)) {
      const item = make('li', '', 'watch-line');
      const title = make('div', '');
      title.append(companyAnchor(market, issuer), make('small', labels[market]));
      const following = Boolean(watchFor(market, issuer));
      item.append(title, button(following ? 'Ne plus suivre' : 'Suivre', () => toggleWatch(market, issuer)));
      results.append(item);
    }
    if (!catalog.size) results.append(make('li', 'Aucune société correspondante dans les dépôts enregistrés.', 'watch-empty'));
  }

  function watchSettings(watch) {
    const details = make('details', '', 'watch-config');
    details.append(make('summary', 'Régler l’alerte'));
    const controls = make('div', '', 'tools filters');
    const side = select([['all', 'Achats et ventes'], ['P', 'Achats seulement'], ['S', 'Ventes seulement']], watch.side);
    const minimum = Object.assign(make('input', ''), { type: 'number', min: '0', step: '1', placeholder: 'Sans minimum', value: watch.minimum || '' });
    const currency = select([['EUR', 'EUR'], ['USD', 'USD'], ['GBP', 'GBP'], ['CHF', 'CHF']], watch.currency);
    controls.append(field('Opérations à surveiller', side), field('Montant minimum', minimum), field('Devise du minimum', currency));
    const savedRule = make('p', '', 'watch-empty');
    const showRule = () => {
      const direction = { all: 'Achats et ventes', P: 'Achats seulement', S: 'Ventes seulement' }[watch.side];
      savedRule.textContent = direction + (watch.minimum ? ' à partir de ' + formatCurrency(watch.minimum, watch.currency) : ' · sans minimum');
    };
    const update = () => {
      watch.side = side.value;
      const threshold = Number(minimum.value);
      watch.minimum = Number.isFinite(threshold) ? Math.max(0, threshold) : 0;
      watch.currency = currency.value;
      persist();
      showRule();
      recalculateAlerts();
      renderAlerts();
    };
    for (const control of [side, currency]) control.addEventListener('change', update);
    minimum.addEventListener('input', update);
    showRule();
    details.append(controls, savedRule);
    return details;
  }

  function renderWatches() {
    const target = $('watch-companies');
    if (!watches.length) {
      target.replaceChildren(make('p', 'Ta liste est vide. Recherche une société ou suis-la depuis sa fiche.', 'watch-empty'));
      return;
    }
    const list = make('ul', '', 'watch-list');
    for (const watch of watches) {
      const item = make('li', '');
      const line = make('div', '', 'watch-line');
      const caption = make('div', '');
      caption.append(companyAnchor(watch.market, watch.issuer), make('small', labels[watch.market]));
      const remove = button('Retirer', () => toggleWatch(watch.market, watch.issuer));
      remove.setAttribute('aria-label', 'Retirer ' + watch.issuer);
      line.append(caption, remove);
      item.append(line, watchSettings(watch));
      list.append(item);
    }
    target.replaceChildren(list);
  }

  function recalculateAlerts() {
    watchAlerts = watches.length ? matchingAlerts(watches, [...getRows('FR'), ...getRows('US')]) : [];
    watchAlerts.sort((a, b) => Date.parse(b.row.published) - Date.parse(a.row.published));
    const unread = watchAlerts.filter(item => item.unread).length;
    $('watch-count').hidden = !unread;
    $('watch-count').textContent = String(unread);
    $('watch-read').hidden = !unread;
  }

  function renderAlerts() {
    const target = $('watch-alerts');
    if (!watchAlerts.length) {
      target.replaceChildren(make('p', 'Aucune opération correspondant à tes alertes depuis le début de ton suivi.', 'watch-empty'));
      return;
    }
    const list = make('ul', '', 'watch-list');
    for (const { row, unread } of watchAlerts.slice(0, 100)) {
      const market = row.market ?? 'US';
      const item = make('li', '', 'watch-line');
      const caption = make('div', '');
      const action = row.code === 'P' ? 'Achat' : 'Vente';
      const value = amount(row);
      caption.append(companyAnchor(market, row.issuer), make('small', [action, row.owner, displayDate.format(new Date(row.published)),
        value === null ? '' : formatCurrency(value, row.currency)].filter(Boolean).join(' · ')));
      const received = Date.parse(row.firstSeen);
      if (received > Date.parse(row.published) + 86_400_000) {
        caption.append(make('small', 'Dépôt récupéré le ' + displayDate.format(received)));
      }
      item.append(caption);
      if (unread) item.append(make('span', 'Nouveau', 'alert-new'));
      list.append(item);
    }
    target.replaceChildren(list);
  }

  function renderCurrent(refreshSettings = false) {
    recalculateAlerts();
    if (!$('societe').hidden && currentCompany) renderCompany(currentCompany);
    if (!$('suivi').hidden) {
      renderSearch();
      if (refreshSettings) renderWatches();
      renderAlerts();
    }
  }

  $('company-follow').addEventListener('click', () => {
    if (currentCompany) toggleWatch(currentCompany.market, currentCompany.issuer);
  });
  $('company-days').addEventListener('change', () => {
    companyLimit = 20;
    if (currentCompany) renderCompany(currentCompany);
  });
  $('company-more').addEventListener('click', () => {
    companyLimit += 20;
    if (currentCompany) renderCompany(currentCompany);
  });
  $('watch-search').addEventListener('input', renderSearch);
  $('watch-refresh').addEventListener('click', refresh);
  function reloadWatches() {
    watches = loadWatches();
    renderCurrent(true);
  }
  window.addEventListener(watchImportEvent, reloadWatches);
  window.addEventListener('storage', event => {
    if (event.key === watchStorage) reloadWatches();
  });
  const snapshot = make('details', '', 'watch-config');
  const snapshotContent = make('pre', '');
  snapshotContent.style.overflow = 'auto';
  snapshotContent.tabIndex = 0;
  const snapshotDownload = button('Télécharger le JSON', () => {
    const json = refreshSnapshot();
    if (json === null) return;
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
    const link = Object.assign(make('a', ''), { href: url, download: 'vigie-marche-suivi-v1.json' });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  snapshotDownload.disabled = true;
  snapshot.append(make('summary', 'Exporter le suivi enregistré'), snapshotContent, snapshotDownload);

  function refreshSnapshot() {
    try {
      const json = JSON.stringify(watchSnapshot(localStorage), null, 2);
      snapshotContent.textContent = json;
      snapshotDownload.disabled = false;
      return json;
    } catch {
      snapshotContent.textContent = 'Le suivi enregistré dans ce navigateur est illisible ou inaccessible.';
      snapshotDownload.disabled = true;
      return null;
    }
  }

  snapshot.addEventListener('toggle', () => {
    if (snapshot.open) refreshSnapshot();
  });
  $('watch-companies').after(snapshot);
  $('watch-read').addEventListener('click', () => {
    for (const { row, unread } of watchAlerts) {
      if (!unread) continue;
      const watch = watchFor(row.market ?? 'US', row.issuer);
      watch.seenIds = [...(watch.seenIds ?? []), row.id].slice(-1000);
    }
    persist();
    recalculateAlerts();
    renderAlerts();
  });

  return {
    render: renderCurrent,
    setCompany(company) {
      if (currentCompany?.market !== company?.market || currentCompany?.issuer !== company?.issuer ||
          currentCompany?.isin !== company?.isin) {
        companyLimit = 20;
        if (!company) renderCompanyMarket(null);
      }
      currentCompany = company;
    },
    hasWatches: () => watches.length > 0,
  };
}
