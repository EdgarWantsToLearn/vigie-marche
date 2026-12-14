import { normalize } from './analysis.mjs';
import { resolveInstrument } from './instrument-identity.mjs';

export function filterCompanyRows(rows, kind) {
  if (kind === 'all') return rows;
  return rows.filter(row => kind === 'trades'
    ? row.code === 'P' || row.code === 'S'
    : row.code === kind);
}

export function matchesCompanySearch(row, query) {
  const resolved = resolveInstrument(row);
  const instrument = resolved.status === 'verified' ? resolved.instrument : null;
  return normalize([row.issuer, row.ticker, row.isin, instrument?.ticker, instrument?.isin]
    .filter(Boolean).join(' ')).includes(normalize(query.trim()));
}
