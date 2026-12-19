import { publicationImpact } from './publication-impact.mjs';
import { declarationPath } from './declaration.mjs';

let controller;
const $ = id => document.getElementById(id);
const fmt = value => (value >= 0 ? '+' : '−') + Math.abs(value).toFixed(2).replace('.', ',');
export const impactValueLines = (value, benchmarkName) => [
  'Titre ' + fmt(value.stock) + ' %',
  'Écart au ' + benchmarkName + ' ' + fmt(value.excess) + ' point' + (Math.abs(value.excess) === 1 ? '' : 's'),
];
export const impactHorizonLabel = status => status === 'pending' ? 'En attente' : 'Cours manquant';
const cell = (text, className = '') => Object.assign(document.createElement('td'), { textContent: text, className });

export async function renderPublicationImpact(identity, filings, market) {
  controller?.abort();
  const status = $('company-impact-status');
  const body = $('company-impact-rows');
  body.replaceChildren();
  if (!identity?.yahooSymbol) {
    status.textContent = 'Aucun titre vérifié pour calculer les rendements.';
    return;
  }
  if (!filings?.length) {
    status.textContent = 'Titre vérifié. Aucune déclaration sur la période choisie.';
    return;
  }
  controller = new AbortController();
  const signal = controller.signal;
  status.textContent = 'Calcul des rendements après publication…';
  const benchmarkSymbol = market === 'FR' ? '^FCHI' : 'SPY';
  const benchmarkName = market === 'FR' ? 'CAC 40' : 'S&P 500 (SPY)';
  const query = market === 'FR' ? new URLSearchParams({ isin: identity.isin })
    : new URLSearchParams({ cik: identity.issuerCik, ticker: identity.ticker });
  try {
    const urls = ['/api/company-market?' + query, '/api/tools/history?' + new URLSearchParams({symbol: benchmarkSymbol, period: '6mo', interval: '1d'})];
    const responses = await Promise.all(urls.map(url => fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(58_000)]) })));
    if (responses.some(response => !response.ok)) throw new Error('Données de cours indisponibles');
    const [stock, benchmark] = await Promise.all(responses.map(response => response.json()));
    if (stock.symbol !== identity.yahooSymbol || stock.source !== 'yahoo_finance' ||
        benchmark.symbol !== benchmarkSymbol || benchmark.source !== 'yahoo_finance' ||
        !Array.isArray(stock.bars) || !Array.isArray(benchmark.bars)) throw new Error('Sources de cours non concordantes');
    const events = publicationImpact(filings, stock.bars, benchmark.bars, market).slice(0, 20);
    if (signal.aborted) return;
    if (!events.length) { status.textContent = 'Aucun achat ou vente à mesurer sur cette période.'; return; }
    for (const event of events) {
      const row = document.createElement('tr');
      const filing = document.createElement('td');
      const link = Object.assign(document.createElement('a'), { href: declarationPath(market, filings.find(item => item.accession === event.accession).id), textContent: event.published });
      filing.append(link);
      const operation = (event.side === 'P' ? 'Achat' : event.side === 'S' ? 'Vente' : 'Achats et ventes') +
        (event.operations > 1 ? ' · ' + event.operations + ' opérations' : '');
      row.append(filing, cell(event.owners.join(', ') || 'Non renseigné'), cell(event.executed || '—'), cell(operation), cell(event.baseline || '—'));
      for (const n of [1, 5, 20]) {
        const value = event.horizons[n];
        const td = cell(value ? '' : impactHorizonLabel(event.horizonStatus[n]));
        if (value) td.append(...impactValueLines(value, benchmarkName).map(line => Object.assign(document.createElement('span'), { textContent: line, className: 'impact-line' })));
        td.title = value ? 'Rendement du titre et écart au ' + benchmarkName + ' · séance du ' + value.day
          : event.horizonStatus[n] === 'pending' ? 'Horizon en attente de nouvelles séances de cotation'
            : 'Données historiques du titre ou de l’indice manquantes';
        row.append(td);
      }
      body.append(row);
    }
    status.textContent = 'Rendement du titre et écart au ' + benchmarkName + ' en points après 1, 5 et 20 séances. Départ : première clôture après la publication. Cours ajustés Yahoo Finance, éventuellement différés.' +
      (stock.cache_status === 'saved' || benchmark.cache_status === 'saved' ? ' Dernières séries enregistrées : les séances récentes peuvent manquer.' : '');
  } catch {
    if (!signal.aborted) status.textContent = 'Calcul indisponible : les cours du titre ou de l’indice n’ont pas pu être vérifiés.';
  }
}
