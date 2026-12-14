import { referenceFunds } from './funds.mjs';
import { fundImpactDetails } from './fund-impact-panel.js';

const formatDate = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: 'UTC' });
const quantity = new Intl.NumberFormat('fr-FR');
const signed = new Intl.NumberFormat('fr-FR', { signDisplay: 'always' });
const dollars = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'USD', currencyDisplay: 'code', maximumFractionDigits: 0 });
const statuses = {
  live: 'Dépôts SEC vérifiés pour les trois déclarants.',
  partial: 'Vérification partielle de la SEC. Consulte le statut de chaque déclarant.',
  stale: 'Mise à jour des dépôts SEC indisponible. Les dernières données vérifiées sont affichées avec leur date.',
  unavailable: 'Dépôts 13F temporairement indisponibles.',
};
let pending;
let rendered = false;

function make(tag, label = '', className = '') {
  return Object.assign(document.createElement(tag), { textContent: label, className });
}

function sourceLink(label, href) {
  return Object.assign(make('a', label, 'source'), { href, target: '_blank', rel: 'noopener noreferrer' });
}

function dateLabel(date) {
  return formatDate.format(new Date(date));
}

function quarterLabel(date) {
  const quarter = Number(date.slice(5, 7)) / 3;
  return 'T' + quarter + ' ' + date.slice(0, 4) + ' · clôture au ' + dateLabel(date);
}

function sources(report) {
  const line = make('p', '', 'ideas-split idea-evidence funds-filings');
  line.append(make('strong', quarterLabel(report.reportDate), 'idea-date'));
  for (const filing of report.filings) {
    const type = filing.amendment ? 'Amendement du ' : 'Dépôt du ';
    line.append(sourceLink(type + dateLabel(filing.filedOn), filing.url));
  }
  return line;
}

function positionList(rows, value, note) {
  const list = make('ul', '', 'analysis-list');
  for (const row of rows) {
    const item = make('li');
    const line = make('div', '', 'rank-row funds-position');
    line.append(make('strong', row.issuer), make('span', value(row)));
    item.append(line, make('small', row.security + ' · ' + note(row), 'rank-subtitle'));
    list.append(item);
  }
  return list;
}

function changeLabel(row) {
  if (row.change === 'appeared') return 'Nouvelle ligne déclarée';
  if (row.change === 'disappeared') return 'Ligne absente au dernier trimestre';
  return signed.format(row.difference) + ' titres';
}

function managerCard(manager) {
  const article = make('article', '', 'idea-card funds-card');
  const heading = make('div', '', 'ideas-split');
  heading.append(make('h2', manager.name), make('span', 'CIK ' + manager.cik, 'idea-market'));
  article.append(heading);
  if (!manager.current) {
    article.append(make('p', 'Dépôt temporairement indisponible.', 'view-note'),
      sourceLink('Dépôts sur EDGAR', 'https://www.sec.gov/edgar/browse/?CIK=' + manager.cik + '&type=13F-HR'));
    return article;
  }
  if (manager.status === 'stale') {
    article.append(make('p', 'Données vérifiées le ' + dateLabel(manager.referenceCheckedOn), 'view-note'));
  }
  article.append(sources(manager.current), make('h3', 'Principales positions déclarées', 'funds-subheading'));
  if (manager.positions.length) {
    article.append(positionList(manager.positions, row => dollars.format(row.value), row => quantity.format(row.quantity) + ' titres'));
  } else {
    article.append(make('p', 'Aucun titre dans le périmètre affiché pour ce dépôt.', 'view-note'));
  }
  const impact = fundImpactDetails(manager);
  if (impact) article.append(impact);
  if (!manager.previous) {
    article.append(make('p', 'Le dépôt du trimestre précédent est indisponible pour la comparaison.', 'view-note'));
    return article;
  }
  const comparison = make('details', '', 'watch-config funds-comparison');
  comparison.append(make('summary', 'Variations de quantité par rapport au trimestre précédent'), sources(manager.previous));
  if (manager.changes.length) {
    comparison.append(make('p', 'Les changements sont classés selon la plus élevée des deux valeurs déclarées.', 'view-note'),
      positionList(manager.changes, changeLabel, row => row.cusip));
  } else {
    comparison.append(make('p', 'Aucune variation de quantité dans les positions comparées.', 'view-note'));
  }
  article.append(comparison);
  return article;
}

export async function renderFunds() {
  const status = document.getElementById('funds-status');
  const results = document.getElementById('funds-results');
  if (!status || !results) return;
  const paint = data => {
    results.replaceChildren(...data.managers.map(managerCard));
    status.textContent = statuses[data.status] ?? statuses.unavailable;
    rendered = true;
  };
  if (location.protocol === 'file:') {
    paint(referenceFunds());
    status.textContent = 'Copie hors ligne des dépôts SEC vérifiés, avec leur date.';
    return;
  }
  if (!pending) {
    status.textContent = 'Vérification des dépôts 13F…';
    results.setAttribute('aria-busy', 'true');
    pending = fetch('/api/funds', { signal: AbortSignal.timeout(8500) }).then(response => {
      if (!response.ok) throw new Error('Dépôts 13F indisponibles.');
      return response.json();
    }).then(paint).catch(() => {
      if (rendered) status.textContent = 'Vérification indisponible. Les dernières données chargées restent affichées.';
      else paint(referenceFunds());
    }).finally(() => {
      results.removeAttribute('aria-busy');
      pending = undefined;
    });
  }
  return pending;
}
