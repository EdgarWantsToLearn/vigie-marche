import { companyPath } from './panels.js';
import { findEligibleCandidates, marketIdeas } from './ideas.mjs';
import { peaMarketPage, recentPeaReference, sp500Pea } from './pea-reference.mjs';

const $ = id => document.getElementById(id);
const make = (name, value, className) => Object.assign(document.createElement(name), { textContent: value, className: className ?? '' });
const countryNames = { FR: 'France', US: 'États-Unis' };
const feedNames = { FR: 'AMF', US: 'SEC' };
const labels = { priority: 'Achats groupés', watch: 'Achats relevés', uncertain: 'Ventes sans ISIN', mixed: 'Achats et ventes' };
const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: 'UTC' });
const counts = new Intl.NumberFormat('fr-FR');
const eligibilityCache = new Map();
const activeChecks = new Map();
const batchTimeout = 7_000;
const scanTimeout = 18_000;
let revision = 0;

function sourceLink(label, href) {
  return Object.assign(make('a', label, 'source'), { href, target: '_blank', rel: 'noopener noreferrer' });
}

export async function checkEligibility(ids, deadline = Date.now() + batchTimeout) {
  const isins = [...new Set(ids)];
  if (location.protocol === 'file:') return Object.fromEntries(isins.map(isin => [isin, recentPeaReference(isin)]));
  const missing = isins.filter(isin => !(eligibilityCache.get(isin)?.until > Date.now()));
  if (missing.length) {
    const query = new URLSearchParams(missing.map(isin => ['isin', isin])).toString();
    if (!activeChecks.has(query)) {
      const timeout = Math.min(batchTimeout, Math.max(1, deadline - Date.now()));
      const request = fetch('/api/pea?' + query, { signal: AbortSignal.timeout(timeout) }).then(response => {
        if (!response.ok) throw new Error('Vérification PEA indisponible');
        return response.json();
      }).then(({ instruments }) => {
        for (const isin of missing) {
          const entry = instruments[isin];
          if (!entry) continue;
          const now = Date.now();
          const time = entry.status === 'unknown' || entry.reference ? 3 * 60_000 : 6 * 60 * 60_000;
          const recheck = entry.reference ? now + time : (entry.verifiedAt ?? now) + time;
          eligibilityCache.set(isin, { entry, until: Math.min(entry.expiresAt ?? Infinity, recheck) });
        }
      }).finally(() => {
        activeChecks.delete(query);
      });
      activeChecks.set(query, request);
    }
    await activeChecks.get(query);
  }
  return Object.fromEntries(isins.map(isin => {
    const entry = eligibilityCache.get(isin)?.entry;
    return [isin, entry?.expiresAt <= Date.now() ? undefined : entry];
  }));
}

function countText(value, singular, plural) {
  return counts.format(value) + ' ' + (value === 1 ? singular : plural);
}

function eligibilityNote(eligibility) {
  const checked = dateFormat.format(Date.parse(eligibility.checkedOn));
  const provider = eligibility.provider ?? 'Euronext';
  if (eligibility.reference) return 'Dernière confirmation PEA le ' + checked + ' · ' + provider;
  if (eligibility.verification === 'cache') return 'PEA confirmé le ' + checked + ' · ' + provider + ' · résultat récent conservé';
  return 'PEA vérifié en ligne le ' + checked + ' · ' + provider;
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
  const unidentified = item.unidentifiedSales.length;
  const sales = item.sales.length ? countText(item.sales.length, 'vente rattachée à cet ISIN', 'ventes rattachées à cet ISIN') +
    (hasPlans ? ' · ' + countText(hasPlans, 'liée à un plan', 'liées à un plan') : '') + '.' : '';
  const unresolved = unidentified ? countText(unidentified, 'vente de cet émetteur sans ISIN exploitable',
    'ventes de cet émetteur sans ISIN exploitable') + '.' : '';
  const opposing = [sales, unresolved].filter(Boolean).join(' ') || 'Aucune vente de ce titre relevée dans les dépôts couverts.';
  const reason = item.cluster >= 2
    ? countText(item.cluster, 'acheteur', 'acheteurs') + ' sur un même intervalle de 7 jours.'
    : 'Achats sans plan signalé dans les dépôts retenus.';
  const figures = [...item.values].map(([currency, value]) => formatCurrency(value, currency)).join(' · ');
  const execution = dateFormat.format(Date.parse(item.latest.date));
  const published = Date.parse(item.latest.published);
  const dates = 'Dernier achat exécuté le ' + execution + (Number.isFinite(published) ? ' · Dépôt publié le ' + dateFormat.format(published) : '');
  const evidence = make('div', '', 'ideas-split idea-evidence');
  const company = Object.assign(make('a', 'Fiche société', 'button active-button'), { href: companyPath(item.market, item.issuer, item.isin) });
  evidence.append(company);
  if (item.latest.source) evidence.append(sourceLink('Dépôt du dernier achat · ' + feedNames[item.market], item.latest.source));
  evidence.append(sourceLink('Source PEA · ' + (eligibility.provider ?? 'Euronext'), eligibility.source));
  card.append(header, make('p', item.isin + ' · ' + eligibilityNote(eligibility), 'idea-date'),
    make('p', buying + ' · ' + figures, 'idea-buying'), make('p', reason + ' ' + opposing, 'view-note'),
    make('p', dates, 'idea-date'), evidence);
  return card;
}

function etfCard(eligibility) {
  const card = make('article', '', 'idea-card');
  const header = make('div', '', 'ideas-split');
  header.append(make('h3', 'Amundi PEA S&P 500 UCITS ETF Acc'), make('span', 'ETF', 'idea-label priority'));
  const evidence = make('div', '', 'ideas-split idea-evidence');
  evidence.append(sourceLink('Source PEA · ' + (eligibility.provider ?? 'Euronext'), eligibility.source));
  if (eligibility.provider !== 'Euronext') evidence.append(sourceLink('Fiche de cotation · Euronext', peaMarketPage(sp500Pea, 'XPAR')));
  card.append(header, make('p', sp500Pea + ' · PSP5 · ' + eligibilityNote(eligibility), 'idea-date'),
    make('p', 'Exemple de fonds qui suit le S&P 500 par réplication synthétique.', 'view-note'),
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
  $('ideas-candidates-title').textContent = selected === 'FR' ? 'Achats de dirigeants · Actions PEA' : 'S&P 500 via un PEA';
  const status = historyStatus[selected] === 'pending' ? 'Récupération des dépôts'
    : historyStatus[selected] === 'failed' ? 'Historique indisponible · dépôts du fil uniquement'
      : 'Couverture partielle des dépôts';
  $('ideas-status').textContent = status + ' · Opérations exécutées du ' +
    dateFormat.format(report.start) + ' au ' + dateFormat.format(report.end);
  const candidates = selected === 'US' ? [{ isin: sp500Pea }] : report.candidates;
  const deadline = Date.now() + scanTimeout;
  if (candidates.some(({ isin }) => !(eligibilityCache.get(isin)?.until > Date.now())) && location.protocol !== 'file:') {
    picks.replaceChildren(make('p', 'Vérification de l’éligibilité PEA…', 'view-note'));
  }
  const { matches, interrupted, unverified } = await findEligibleCandidates(candidates,
    ids => checkEligibility(ids, deadline), () => renderId === revision && Date.now() < deadline);
  if (renderId !== revision) return;
  if (interrupted) $('ideas-status').textContent += ' · Vérification PEA partielle';
  else if (unverified) $('ideas-status').textContent += ' · ' + countText(unverified, 'ISIN sans confirmation PEA', 'ISIN sans confirmation PEA');
  const cards = matches.map(({ item, eligibility }) => selected === 'US' ? etfCard(eligibility) : candidateCard(item, formatCurrency, eligibility));
  picks.replaceChildren(...(cards.length ? cards : [
    make('p', selected === 'US' ? 'Aucune confirmation PEA disponible pour cet ETF.' :
      'Aucune confirmation PEA disponible pour les achats examinés sur cette période.', 'view-note'),
  ]));
}
