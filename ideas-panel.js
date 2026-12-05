import { companyPath } from './panels.js';
import { marketIdeas } from './ideas.mjs';
import { amundiPea, recentPeaReference, sp500Pea } from './pea-reference.mjs';

const $ = id => document.getElementById(id);
const make = (name, value, className) => Object.assign(document.createElement(name), { textContent: value, className: className ?? '' });
const countryNames = { FR: 'France', US: 'États-Unis' };
const feedNames = { FR: 'AMF', US: 'SEC' };
const labels = { priority: 'À étudier en priorité', watch: 'À surveiller', mixed: 'Signal partagé' };
const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: 'UTC' });
const counts = new Intl.NumberFormat('fr-FR');
const eligibilityCache = new Map();
let activeCheck;
let revision = 0;

function sourceLink(label, href) {
  return Object.assign(make('a', label, 'source'), { href, target: '_blank', rel: 'noopener noreferrer' });
}

async function checkEligibility(ids) {
  const isins = [...new Set(ids)];
  if (location.protocol === 'file:') return Object.fromEntries(isins.map(isin => [isin, recentPeaReference(isin)]));
  const missing = isins.filter(isin => !(eligibilityCache.get(isin)?.until > Date.now()));
  if (missing.length) {
    const query = new URLSearchParams(missing.map(isin => ['isin', isin])).toString();
    if (activeCheck?.query !== query) {
      const request = fetch('/api/pea?' + query, { signal: AbortSignal.timeout(8500) }).then(response => {
        if (!response.ok) throw new Error('Vérification PEA indisponible');
        return response.json();
      }).then(({ instruments }) => {
        for (const isin of missing) {
          const entry = instruments[isin];
          if (entry) eligibilityCache.set(isin, { entry, until: Date.now() + (entry.status === 'unknown' || entry.reference ? 3 : 360) * 60_000 });
        }
      });
      activeCheck = { query, request };
      request.finally(() => {
        if (activeCheck?.request === request) activeCheck = undefined;
      }).catch(() => {});
    }
    await activeCheck.request;
  }
  return Object.fromEntries(isins.map(isin => [isin, eligibilityCache.get(isin)?.entry]));
}

function countText(value, singular, plural) {
  return counts.format(value) + ' ' + (value === 1 ? singular : plural);
}

function marketCard(market, report, selected) {
  const article = make('article', '', 'market-overview' + (selected ? ' selected' : ''));
  const header = make('div', '', 'ideas-split');
  header.append(make('h2', countryNames[market]), make('span', feedNames[market], 'idea-market'));
  const row = make('div', '', 'ideas-split market-flow');
  row.append(make('strong', countText(report.buys, 'achat', 'achats'), 'buy-text'),
    make('strong', countText(report.sales, 'vente', 'ventes'), 'sell-text'));
  const total = report.buys + report.sales;
  const graphic = make('div', '', 'market-flow-bar');
  graphic.setAttribute('aria-hidden', 'true');
  if (total) {
    const share = make('span', '');
    share.style.width = 100 * report.buys / total + '%';
    graphic.append(share);
  } else graphic.className += ' empty-flow';
  const context = make('p', countText(report.companies, 'société couverte', 'sociétés couvertes'), 'view-note');
  const link = market === 'FR'
    ? ['CAC 40 · Euronext', 'https://live.euronext.com/fr/product/indices/FR0003500008-XPAR']
    : ['S&P 500 · FRED', 'https://fred.stlouisfed.org/series/SP500'];
  const benchmark = Object.assign(make('a', link[0], 'source'), { href: link[1], target: '_blank', rel: 'noopener noreferrer' });
  article.append(header, row, graphic, context, benchmark);
  return article;
}

function candidateCard(item, formatCurrency, eligibility) {
  const card = make('article', '', 'idea-card');
  const header = make('div', '', 'ideas-split');
  const title = make('h3', item.issuer);
  const tag = make('span', labels[item.level], 'idea-label ' + item.level);
  header.append(title, tag);
  const buying = countText(item.buys.length, 'achat déclaré', 'achats déclarés') + ' · ' +
    countText(item.buyers, 'acheteur identifié', 'acheteurs identifiés');
  const hasPlans = item.sales.filter(row => row.planned || row.equityPlan).length;
  const opposing = item.sales.length
    ? countText(item.sales.length, 'vente sur la période', 'ventes sur la période') +
      (hasPlans ? ' · ' + countText(hasPlans, 'liée à un plan', 'liées à un plan') : '')
    : 'Aucune vente de ce titre dans les dépôts couverts.';
  const reason = item.cluster >= 2
    ? countText(item.cluster, 'acheteur', 'acheteurs') + ' sur un même intervalle de 7 jours.'
    : 'Achats sans plan signalé dans les dépôts retenus.';
  const figures = [...item.values].map(([currency, value]) => formatCurrency(value, currency)).join(' · ');
  const execution = dateFormat.format(Date.parse(item.latest.date));
  const evidence = make('div', '', 'ideas-split idea-evidence');
  const company = Object.assign(make('a', 'Fiche société', 'button active-button'), { href: companyPath(item.market, item.issuer) });
  const official = Object.assign(make('a', 'Dernier achat · ' + feedNames[item.market], 'source'),
    { href: item.latest.source, target: '_blank', rel: 'noopener noreferrer' });
  evidence.append(company, official, sourceLink('Vérifier sur Euronext', eligibility.source));
  const checked = dateFormat.format(Date.parse(eligibility.checkedOn));
  card.append(header, make('p', 'PEA éligible · ' + item.isin + ' · Vérifié le ' + checked, 'idea-date'),
    make('p', buying + ' · ' + figures, 'idea-buying'), make('p', reason + ' ' + opposing, 'view-note'),
    make('p', 'Dernier achat déclaré le ' + execution, 'idea-date'), evidence);
  return card;
}

function etfCard(eligibility) {
  const card = make('article', '', 'idea-card');
  const header = make('div', '', 'ideas-split');
  header.append(make('h3', 'Amundi PEA S&P 500 UCITS ETF Acc'), make('span', 'ETF · PEA', 'idea-label priority'));
  const checked = dateFormat.format(Date.parse(eligibility.checkedOn));
  const evidence = make('div', '', 'ideas-split idea-evidence');
  evidence.append(sourceLink('Consulter la gamme PEA chez Amundi', amundiPea), sourceLink('Vérifier sur Euronext', eligibility.source));
  card.append(header, make('p', sp500Pea + ' · PSP5 · PEA vérifié le ' + checked, 'idea-date'),
    make('p', 'Exemple de fonds qui suit le S&P 500 par réplication synthétique. Le classement des achats de dirigeants ne s’applique pas à ce fonds.', 'view-note'),
    evidence);
  return card;
}

export async function renderIdeas(getRows, formatCurrency, historyStatus) {
  const renderId = ++revision;
  const selected = $('ideas-market').value;
  const days = Number($('ideas-days').value);
  const markets = Object.keys(countryNames);
  const reports = Object.fromEntries(markets.map(market => [market, marketIdeas(getRows(market), days)]));
  $('ideas-overview').replaceChildren(...markets.map(market => marketCard(market, reports[market], market === selected)));
  const report = reports[selected];
  const picks = $('ideas-candidates');
  $('ideas-candidates-title').textContent = selected === 'FR' ? 'Actions éligibles au PEA' : 'S&P 500 via un PEA';
  const status = historyStatus[selected] === 'pending' ? 'Récupération des dépôts'
    : historyStatus[selected] === 'failed' ? 'Historique indisponible · dépôts du fil uniquement'
      : 'Couverture partielle des dépôts';
  $('ideas-status').textContent = status + ' · Opérations exécutées du ' +
    dateFormat.format(report.start) + ' au ' + dateFormat.format(report.end);
  const candidates = report.candidates.slice(0, 12);
  const ids = selected === 'US' ? [sp500Pea] : candidates.map(item => item.isin);
  if (ids.length && !ids.every(isin => eligibilityCache.get(isin)?.until > Date.now())) {
    picks.replaceChildren(make('p', 'Vérification de l’éligibilité PEA…', 'view-note'));
  }
  let verified = {};
  try { verified = await checkEligibility(ids); }
  catch { if (renderId === revision) $('ideas-status').textContent += ' · Source PEA temporairement indisponible'; }
  if (renderId !== revision) return;
  const cards = selected === 'US'
    ? verified[sp500Pea]?.status === 'eligible' ? [etfCard(verified[sp500Pea])] : []
    : candidates.filter(item => verified[item.isin]?.status === 'eligible').slice(0, 5)
      .map(item => candidateCard(item, formatCurrency, verified[item.isin]));
  picks.replaceChildren(...(cards.length ? cards : [
    make('p', selected === 'US' ? 'L’éligibilité PEA de l’ETF n’a pas pu être confirmée.' :
      'Aucune action avec une éligibilité PEA confirmée pour les achats relevés sur cette période.', 'view-note'),
  ]));
}
