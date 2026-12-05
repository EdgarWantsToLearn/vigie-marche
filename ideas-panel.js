import { companyPath } from './panels.js';
import { marketIdeas } from './ideas.mjs';

const $ = id => document.getElementById(id);
const make = (name, value, className) => Object.assign(document.createElement(name), { textContent: value, className: className ?? '' });
const countryNames = { FR: 'France', US: 'États-Unis' };
const feedNames = { FR: 'AMF', US: 'SEC' };
const labels = { priority: 'À étudier en priorité', watch: 'À surveiller', mixed: 'Signal partagé' };
const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: 'UTC' });
const counts = new Intl.NumberFormat('fr-FR');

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

function candidateCard(item, formatCurrency) {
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
    : 'Aucune vente dans les dépôts couverts pour cette société.';
  const reason = item.cluster >= 2
    ? countText(item.cluster, 'acheteur', 'acheteurs') + ' sur un même intervalle de 7 jours.'
    : 'Achats sans plan signalé dans les dépôts retenus.';
  const figures = [...item.values].map(([currency, value]) => formatCurrency(value, currency)).join(' · ');
  const execution = dateFormat.format(Date.parse(item.latest.date));
  const evidence = make('div', '', 'ideas-split idea-evidence');
  const company = Object.assign(make('a', 'Fiche société', 'button active-button'), { href: companyPath(item.market, item.issuer) });
  const official = Object.assign(make('a', 'Dernier achat · ' + feedNames[item.market], 'source'),
    { href: item.latest.source, target: '_blank', rel: 'noopener noreferrer' });
  evidence.append(company, official);
  card.append(header, make('p', buying + ' · ' + figures, 'idea-buying'), make('p', reason + ' ' + opposing, 'view-note'),
    make('p', 'Dernier achat déclaré le ' + execution, 'idea-date'), evidence);
  return card;
}

export function renderIdeas(getRows, formatCurrency, historyStatus) {
  const selected = $('ideas-market').value;
  const days = Number($('ideas-days').value);
  const markets = Object.keys(countryNames);
  const reports = Object.fromEntries(markets.map(market => [market, marketIdeas(getRows(market), days)]));
  $('ideas-overview').replaceChildren(...markets.map(market => marketCard(market, reports[market], market === selected)));
  const report = reports[selected];
  $('ideas-candidates-title').textContent = 'Sociétés à étudier · ' + countryNames[selected];
  const status = historyStatus[selected] === 'pending' ? 'Récupération des dépôts'
    : historyStatus[selected] === 'failed' ? 'Historique indisponible · dépôts du fil uniquement'
      : 'Couverture partielle des dépôts';
  $('ideas-status').textContent = status + ' · Opérations exécutées du ' +
    dateFormat.format(report.start) + ' au ' + dateFormat.format(report.end);
  const cards = report.candidates.slice(0, 5).map(item => candidateCard(item, formatCurrency));
  $('ideas-candidates').replaceChildren(...(cards.length ? cards : [
    make('p', 'Aucun achat d’actions avec un acheteur identifié et un montant calculable dans les dépôts retenus pour cette période.', 'view-note'),
  ]));
}
