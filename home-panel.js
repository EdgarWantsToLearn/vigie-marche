import { declarationPath } from './declaration.mjs';
import { checkEligibility } from './ideas-panel.js';
import { findEligibleCandidates } from './ideas.mjs';
import { homeCandidates, moveSincePublication } from './home-signals.mjs';
import { instrumentCatalog, resolveInstrument } from './instrument-identity.mjs';
import { companyPath } from './panels.js';
import { catalogCompanyPath, hasRecentFiling, searchVerifiedInstruments } from './company-search.mjs';

const $ = id => document.getElementById(id);
const make = (tag, value, className = '') => Object.assign(document.createElement(tag), { textContent: value, className });
const displayDate = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: 'Europe/Paris' });
const percent = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: 'exceptZero' });
const initialLimit = 3;
const maximum = 6;
let current;
let visibleLimit = initialLimit;
let displayedMatches = [];
let searchRows = () => [];
const verifiedCatalog = instrumentCatalog();

function renderHomeSearch() {
  const results = $('home-search-results');
  const query = $('home-search-input').value.trim();
  results.replaceChildren();
  if (!query) return;
  const matches = searchVerifiedInstruments(query, verifiedCatalog);
  if (!matches.length) {
    results.append(make('li', 'Aucun titre vérifié correspondant. Essayez un nom, un symbole ou un ISIN.', 'view-note'));
    return;
  }
  for (const item of matches) {
    const row = make('li', '', 'home-search-result');
    const label = item.name + ' · ' + item.ticker + (item.isin ? ' · ' + item.isin : '');
    const linkToCompany = link(label, catalogCompanyPath(item), 'issuer-link');
    const market = item.isin ? 'FR' : 'US';
    const status = hasRecentFiling(item, searchRows(market))
      ? 'Déclaration récente dans les données chargées' : 'Titre connu · aucune déclaration récente dans les données chargées';
    row.append(linkToCompany, make('small', status));
    results.append(row);
  }
}

$('home-search-input').addEventListener('input', renderHomeSearch);

function link(label, href, className, external = false) {
  return Object.assign(make('a', label, className), { href, ...(external && { target: '_blank', rel: 'noopener noreferrer' }) });
}

function count(value, one, many) {
  return value + ' ' + (value === 1 ? one : many);
}

async function showMove(outlet, item) {
  const { instrument } = resolveInstrument({ isin: item.isin });
  if (location.protocol === 'file:' || !instrument) {
    outlet.textContent = 'Variation du cours indisponible.';
    return;
  }
  try {
    const response = await fetch('/api/company-market?' + new URLSearchParams({ isin: item.isin }), { signal: AbortSignal.timeout(13_000) });
    if (!response.ok) throw new Error('Cours indisponible');
    const data = await response.json();
    if (data.symbol !== instrument.yahooSymbol || data.currency !== instrument.currency) throw new Error('Cotation non concordante');
    const move = moveSincePublication(data.bars, item.publication.published);
    outlet.textContent = move
      ? percent.format(move.change) + ' % entre les clôtures du ' + date(move.start) + ' et du ' + date(move.end) + ' · Yahoo Finance'
      : 'Variation en attente de deux clôtures après la publication.';
  } catch {
    outlet.textContent = 'Variation du cours indisponible.';
  }
}

function date(value) {
  const time = Date.parse(value);
  return Number.isFinite(time) ? displayDate.format(time) : '';
}

function card(item, eligibility) {
  const article = make('article', '', 'idea-card home-card');
  const header = make('div', '', 'ideas-split');
  const title = make('h2', item.issuer);
  title.tabIndex = -1;
  header.append(title, make('span', 'PEA confirmé', 'idea-label priority'));
  const purchases = count(item.recentBuys.length, 'achat publié', 'achats publiés') + ' ces 7 derniers jours.';
  const reasons = [purchases];
  if (item.cluster >= 2) reasons.push(count(item.cluster, 'acheteur', 'acheteurs') + ' sur une même période de 7 jours.');
  if (item.sales.length) reasons.push(count(item.sales.length, 'vente relevée', 'ventes relevées') + ' sur 30 jours.');
  if (item.unidentifiedSales.length) reasons.push(count(item.unidentifiedSales.length, 'vente sans ISIN', 'ventes sans ISIN') + ' pour la société.');
  const quote = make('p', 'Recherche des clôtures après le dépôt…', 'view-note');
  const actions = make('div', '', 'ideas-split idea-evidence');
  const declaration = link('Voir la déclaration', declarationPath('FR', item.publication.id), 'button primary-button');
  declaration.setAttribute('aria-label', 'Voir la déclaration · ' + item.issuer);
  actions.append(declaration);
  actions.append(link('Voir le cours', companyPath('FR', item.issuer, item.isin, 'cotation'), 'button'));
  if (item.publication.source) actions.append(link('Dépôt AMF', item.publication.source, 'source', true));
  if (eligibility.source) actions.append(link('Source PEA', eligibility.source, 'source', true));
  article.append(header, make('p', reasons.join(' '), 'idea-buying'),
    make('p', 'Dépôt du ' + date(item.publication.published) + ' · ' + item.isin +
      (date(eligibility.checkedOn) ? ' · PEA confirmé le ' + date(eligibility.checkedOn) : ''), 'idea-date'),
    quote, actions);
  showMove(quote, item);
  return article;
}

$('home-more').addEventListener('click', () => {
  const results = $('home-results');
  const extra = displayedMatches.slice(visibleLimit, maximum);
  if (!extra.length) return;
  const cards = extra.map(({ item, eligibility }) => card(item, eligibility));
  visibleLimit = maximum;
  results.append(...cards);
  cards[0].querySelector('h2').focus();
  $('home-more').hidden = true;
});

export function renderHome(rows, historyStatus, force = false, getRows = () => []) {
  searchRows = getRows;
  renderHomeSearch();
  const status = $('home-status');
  const results = $('home-results');
  const candidates = homeCandidates(rows);
  const signature = JSON.stringify([historyStatus, ...candidates.map(item => [
    item.isin, item.publication.id, item.publication.published, item.recentBuys.length, item.cluster, item.sales.length, item.unidentifiedSales.length,
  ])]);
  if (current?.signature === signature && (current.pending || (!force && Date.now() < current.until))) return;
  const state = { signature, pending: true, until: Date.now() + 180_000 };
  const same = current?.signature === signature;
  current = state;
  if (!same) {
    displayedMatches = [];
    $('home-more').hidden = true;
    results.replaceChildren();
  }
  if (!candidates.length) {
    status.textContent = historyStatus === 'pending' ? 'Récupération des déclarations AMF…'
      : historyStatus === 'failed' ? 'Historique AMF indisponible. Consulte les derniers dépôts pour vérifier la source.'
        : 'Aucun achat récent à vérifier dans les déclarations couvertes.';
    state.pending = false;
    return;
  }
  status.textContent = 'Vérification de l’éligibilité PEA…';
  const deadline = Date.now() + 14_000;
  return findEligibleCandidates(candidates, ids => checkEligibility(ids, deadline), () => current === state && Date.now() < deadline, maximum)
    .then(({ matches, unverified, interrupted }) => {
      if (current !== state) return;
      const selected = matches.slice(0, visibleLimit);
      const warning = unverified || interrupted ? ' Certaines vérifications PEA sont indisponibles.' : '';
      status.textContent = selected.length ? 'Achats publiés ces 7 derniers jours · couverture AMF partielle.' + warning
        : 'Aucun titre avec une éligibilité PEA confirmée sur cette période.' + warning;
      if (results.contains(document.activeElement) || document.activeElement === $('home-more')) {
        state.until = 0;
        return;
      }
      displayedMatches = matches;
      results.replaceChildren(...selected.map(({ item, eligibility }) => card(item, eligibility)));
      $('home-more').hidden = matches.length <= selected.length;
    }).finally(() => { state.pending = false; });
}
