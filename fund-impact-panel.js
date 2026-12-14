import { publicationImpact } from './publication-impact.mjs';

const chosen = {
  '0001067983': { cusip: '037833100', symbol: 'AAPL', issuer: 'APPLE INC' },
  '0001350694': { cusip: '67066G104', symbol: 'NVDA', issuer: 'NVIDIA CORPORATION' },
  '0002026053': { cusip: '90353T100', symbol: 'UBER', issuer: 'UBER TECHNOLOGIES INC' },
};
const make = (tag, text = '', className = '') => Object.assign(document.createElement(tag), { textContent: text, className });
const pct = value => (value >= 0 ? '+' : '') + value.toFixed(2) + ' %';

export function fundImpactDetails(manager) {
  const match = chosen[manager.cik];
  const holding = manager.positions?.find(row => row.cusip === match?.cusip && row.issuer === match.issuer);
  const filedOn = manager.current?.filings?.map(filing => filing.filedOn).sort().at(-1);
  if (!holding || !filedOn) return null;
  const details = make('details');
  details.className = 'watch-config funds-comparison';
  details.append(make('summary', 'Cours après le dépôt 13F · ' + match.symbol));
  const result = make('p', 'Ouvrez pour calculer les rendements.', 'view-note');
  details.append(result);
  let loaded = false;
  details.addEventListener('toggle', async () => {
    if (!details.open || loaded) return;
    loaded = true;
    if (location.protocol === 'file:') { result.textContent = 'L’API de marché locale est nécessaire.'; return; }
    result.textContent = 'Calcul des rendements…';
    const paths = [match.symbol, 'SPY'].map(symbol => '/api/tools/history?' +
      new URLSearchParams({ symbol, period: '6mo', interval: '1d' }));
    try {
      const responses = await Promise.all(paths.map(path => fetch(path, { signal: AbortSignal.timeout(14_000) })));
      if (responses.some(response => !response.ok)) throw new Error('Données indisponibles');
      const [asset, benchmark] = await Promise.all(responses.map(response => response.json()));
      if (asset.symbol !== match.symbol || benchmark.symbol !== 'SPY' ||
          asset.source !== 'yahoo_finance' || benchmark.source !== 'yahoo_finance') throw new Error('Sources non concordantes');
      const event = publicationImpact([{ accession: manager.cik, published: filedOn, code: 'P' }],
        asset.bars, benchmark.bars, 'US')[0];
      if (!event?.baseline) { result.textContent = 'Historique insuffisant depuis le dépôt.'; return; }
      const line = [1, 5, 20].map(n => {
        const value = event.horizons[n];
        return '+' + n + ' séance' + (n > 1 ? 's' : '') + ' : ' +
          (value ? pct(value.stock) + ' / ' + pct(value.excess) : 'non disponible');
      }).join(' · ');
      result.textContent = match.symbol + ' · dépôt du ' + filedOn + ' · première clôture après dépôt le ' +
        event.baseline + ' · titre / écart au S&P 500 (SPY) · ' + line +
        '. Position déclarée au trimestre, pas un achat à la date du dépôt. Cours ajustés, éventuellement différés.';
    } catch { result.textContent = 'Cours indisponibles pour cette position ou pour l’indice.'; }
  });
  return details;
}
