import { declarationPath } from './declaration.mjs';
import { checkEligibility } from './ideas-panel.js';
import { findEligibleCandidates } from './ideas.mjs';
import { homeCandidates, moveSincePublication } from './home-signals.mjs';
import { resolveInstrument } from './instrument-identity.mjs';

const $ = id => document.getElementById(id);
const make = (tag, value, className = '') => Object.assign(document.createElement(tag), { textContent: value, className });
const displayDate = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: 'Europe/Paris' });
const percent = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: 'exceptZero' });
let current;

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
  header.append(make('h2', item.issuer), make('span', 'PEA confirmé', 'idea-label priority'));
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
  if (item.publication.source) actions.append(link('Dépôt AMF', item.publication.source, 'source', true));
  if (eligibility.source) actions.append(link('Source PEA', eligibility.source, 'source', true));
  article.append(header, make('p', reasons.join(' '), 'idea-buying'),
    make('p', 'Dépôt du ' + date(item.publication.published) + ' · ' + item.isin +
      (date(eligibility.checkedOn) ? ' · PEA confirmé le ' + date(eligibility.checkedOn) : ''), 'idea-date'),
    quote, actions);
  showMove(quote, item);
  return article;
}

export function renderHome(rows, historyStatus, force = false) {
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
  if (!same) results.replaceChildren();
  if (!candidates.length) {
    status.textContent = historyStatus === 'pending' ? 'Récupération des déclarations AMF…'
      : historyStatus === 'failed' ? 'Historique AMF indisponible. Consulte les derniers dépôts pour vérifier la source.'
        : 'Aucun achat récent à vérifier dans les déclarations couvertes.';
    state.pending = false;
    return;
  }
  status.textContent = 'Vérification de l’éligibilité PEA…';
  const deadline = Date.now() + 14_000;
  return findEligibleCandidates(candidates, ids => checkEligibility(ids, deadline), () => current === state && Date.now() < deadline)
    .then(({ matches, unverified, interrupted }) => {
      if (current !== state) return;
      const selected = matches.slice(0, 3);
      const warning = unverified || interrupted ? ' Certaines vérifications PEA sont indisponibles.' : '';
      status.textContent = selected.length ? 'Achats publiés ces 7 derniers jours · couverture AMF partielle.' + warning
        : 'Aucun titre avec une éligibilité PEA confirmée sur cette période.' + warning;
      if (results.contains(document.activeElement)) {
        state.until = 0;
        return;
      }
      results.replaceChildren(...selected.map(({ item, eligibility }) => card(item, eligibility)));
    }).finally(() => { state.pending = false; });
}
