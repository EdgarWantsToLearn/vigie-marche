export const portfolioStorage = 'vigie-marche-portfolio-v1';
export const maxPositions = 100;
export const exactSymbol = value => typeof value === 'string' && value.length <= 20 &&
  /^(?:\^)?[A-Z0-9][A-Z0-9.-]{0,18}(?:=[A-Z0-9])?$/.test(value);

function text(value, maxLength, label, { trim = true } = {}) {
  if (typeof value !== 'string' || value.length > maxLength) throw new Error(label + ' invalide.');
  return trim ? value.trim() : value;
}

export function currencyCode(value) {
  if (value === 'GBp' || value === 'GBX') return 'GBp';
  return typeof value === 'string' && /^[a-zA-Z]{3}$/.test(value) ? value.toUpperCase() : null;
}

function quantityOrPrice(value, label) {
  if (typeof value !== 'number' || value < 1e-12 || value > 1e15 || !Number.isFinite(value)) {
    throw new Error(label + ' doit être un nombre positif.');
  }
  return value;
}

export function localDay(now = new Date()) {
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((part, index) => String(part).padStart(index ? 2 : 4, '0')).join('-');
}

function positionDate(value) {
  if (value == null || value === '') return null;
  const day = new Date(value);
  if (typeof value !== 'string' || value.startsWith('0000-') || !/^\d{4}-\d{2}-\d{2}$/.test(value) || !Number.isFinite(+day) ||
      day.toISOString().slice(0, 10) !== value || value > localDay()) throw new Error('Date d’achat invalide.');
  return value;
}

function importedId(row) {
  if (!row || !Number.isSafeInteger(row.id) || row.id <= 0) throw new Error('Identifiant SQLite invalide.');
  return 'finance:' + row.id;
}

export function normalizePosition(row, { legacy = false } = {}) {
  const ticker = text(row.ticker, 40, 'Symbole').toUpperCase();
  const rawCurrency = row.buy_currency == null ? '' : text(row.buy_currency, 3, 'Devise');
  const buyCurrency = currencyCode(rawCurrency);
  if (!ticker || (!legacy && !exactSymbol(ticker))) throw new Error('Saisissez le symbole Yahoo Finance exact.');
  if ((!legacy || rawCurrency) && !buyCurrency) throw new Error('Indiquez la devise du prix d’achat.');
  return {
    ticker,
    quantity: quantityOrPrice(row.quantity, 'La quantité'),
    buy_price: quantityOrPrice(row.buy_price, 'Le prix d’achat'),
    buy_currency: buyCurrency,
    buy_date: positionDate(row.buy_date),
    notes: text(row.notes ?? '', 10000, 'Notes', { trim: false }),
  };
}

function referenceTicker(row) {
  const ticker = text(row.ticker, 40, 'Symbole').toUpperCase();
  if (!ticker) throw new Error('Le symbole est obligatoire.');
  return ticker;
}

function normalizeTrade(row, { legacy = false } = {}) {
  const ticker = referenceTicker(row);
  if (!legacy && !exactSymbol(ticker)) throw new Error('Saisissez le symbole Yahoo Finance exact.');
  if (!['buy', 'sell'].includes(row.side)) throw new Error('Sens de l’exécution invalide.');
  const execDate = positionDate(row.exec_date);
  if (!execDate) throw new Error('La date d’exécution est obligatoire.');
  const execPrice = quantityOrPrice(row.exec_price, 'Le prix d’exécution');
  const vwap = row.vwap == null ? null : quantityOrPrice(row.vwap, 'Le VWAP');
  const slippage = legacy ? row.slippage_bps ?? null :
    vwap == null ? null : ((execPrice - vwap) / vwap) * 10000 * (row.side === 'buy' ? 1 : -1);
  if (slippage !== null && !Number.isFinite(slippage)) throw new Error('Écart au VWAP invalide.');
  return {
    ticker, side: row.side, quantity: quantityOrPrice(row.quantity, 'La quantité'), exec_price: execPrice,
    exec_date: execDate, vwap, slippage_bps: slippage, notes: text(row.notes ?? '', 10000, 'Notes', { trim: false }),
  };
}

function importRows(rows, key, convert) {
  if (!Array.isArray(rows) || rows.length > 2000) throw new Error('Liste ' + key + ' invalide ou trop longue.');
  const ids = new Set();
  return rows.map((row, index) => {
    try {
      const id = importedId(row);
      if (ids.has(id)) throw new Error('Identifiant SQLite en double.');
      ids.add(id);
      return { id, ...convert(row), added_at: row.added_at == null ? null : text(row.added_at, 40, 'Horodatage') };
    } catch (error) {
      throw new Error(key + ' ' + (index + 1) + ' — ' + error.message);
    }
  });
}

export function parseFinanceSnapshot(raw) {
  const snapshot = JSON.parse(raw);
  if (snapshot?.schema_version !== 1 || snapshot.source !== 'finance-dashboard' || !snapshot.records) {
    throw new Error('Sélectionnez un export Finance Dashboard au format v1.');
  }
  const { favorites, price_alerts: alerts, positions, trades } = snapshot.records;
  return {
    favorites: importRows(favorites, 'Favori', row => ({
      ticker: referenceTicker(row),
      name: text(row.name ?? '', 500, 'Nom'),
    })),
    price_alerts: importRows(alerts, 'Alerte', row => {
      if (!['above', 'below'].includes(row.condition) || ![0, 1].includes(row.active)) {
        throw new Error('Condition ou état invalide.');
      }
      return {
        ticker: referenceTicker(row), condition: row.condition, active: row.active,
        price: quantityOrPrice(row.price, 'Le seuil'),
        created_at: row.created_at == null ? null : text(row.created_at, 40, 'Horodatage'),
      };
    }),
    positions: importRows(positions, 'Position', row => normalizePosition(row, { legacy: true })),
    trades: importRows(trades ?? [], 'Exécution', row => normalizeTrade(row, { legacy: true })),
  };
}

export function emptyPortfolio() {
  return { schema_version: 1, favorites: [], price_alerts: [], positions: [], trades: [], removed_position_keys: [] };
}

export function loadPortfolio(storage) {
  const raw = storage.getItem(portfolioStorage);
  if (raw === null) return emptyPortfolio();
  const state = JSON.parse(raw);
  if (state?.schema_version !== 1 || !['positions', 'favorites', 'price_alerts', 'removed_position_keys']
    .every(key => Array.isArray(state[key]))) throw new Error('Le portefeuille local est illisible.');
  if (state.trades != null && !Array.isArray(state.trades)) throw new Error('Le journal local est illisible.');
  return { ...state, trades: state.trades ?? [] };
}

export function savePortfolio(storage, state) {
  storage.setItem(portfolioStorage, JSON.stringify(state));
}

function importSignature(key, row) {
  if (key === 'favorites') return JSON.stringify([row.ticker]);
  // Retain distinct lots and alerts in the source, including otherwise identical rows.
  if (key === 'positions') return JSON.stringify([row.id, row.ticker, row.quantity, row.buy_price, row.buy_date, row.added_at]);
  if (key === 'trades') return JSON.stringify([row.id, row.ticker, row.side, row.quantity, row.exec_price, row.exec_date, row.added_at]);
  return JSON.stringify([row.id, row.ticker, row.condition, row.price, row.created_at]);
}

export function mergeFinanceSnapshot(state, records) {
  const next = { ...state };
  const added = {};
  for (const key of ['favorites', 'price_alerts', 'positions', 'trades']) {
    const saved = new Set(state[key].map(row => row.import_key ?? importSignature(key, row)));
    if (key === 'positions') for (const signature of state.removed_position_keys) saved.add(signature);
    const rows = [];
    for (const row of records[key]) {
      const signature = importSignature(key, row);
      if (saved.has(signature)) continue;
      saved.add(signature);
      rows.push({ ...row, id: crypto.randomUUID(), import_key: signature });
    }
    next[key] = [...state[key], ...rows];
    added[key] = rows.length;
  }
  if (next.positions.length > maxPositions) throw new Error('Le portefeuille peut contenir jusqu’à ' + maxPositions + ' positions.');
  return { state: next, added };
}

export function replacePosition(state, fields, id = null) {
  const previous = state.positions.find(row => row.id === id);
  if (id && !previous) throw new Error('Cette position n’existe plus.');
  if (!previous && state.positions.length >= maxPositions) throw new Error('Le portefeuille est complet.');
  const values = normalizePosition(fields, { legacy: Boolean(previous) });
  if (!previous && !values.buy_date) throw new Error('Indiquez la date d’achat.');
  if (previous && values.ticker !== previous.ticker && !exactSymbol(values.ticker)) {
    throw new Error('Saisissez le symbole Yahoo Finance exact.');
  }
  const position = { ...previous, ...values, id: previous?.id ?? crypto.randomUUID() };
  const positions = previous ? state.positions.map(row => row.id === id ? position : row) : [...state.positions, position];
  return { ...state, positions };
}

export function removePosition(state, id) {
  const position = state.positions.find(row => row.id === id);
  if (!position) throw new Error('Cette position n’existe plus.');
  const removed = position.import_key ? [...state.removed_position_keys, position.import_key] : state.removed_position_keys;
  return { ...state, positions: state.positions.filter(row => row.id !== id), removed_position_keys: removed };
}

export function valuationRequest(state) {
  return state.positions.map(({ id, ticker, quantity, buy_price, buy_currency, buy_date }) => ({
    id, ticker: exactSymbol(ticker) ? ticker : null, quantity, buy_price, buy_currency, buy_date,
  }));
}

export function addJournalTrade(state, fields) {
  return { ...state, trades: [...state.trades, { id: crypto.randomUUID(), ...normalizeTrade(fields) }] };
}

export function journalCsv(rows) {
  const columns = ['ticker', 'side', 'quantity', 'exec_price', 'exec_date', 'vwap', 'slippage_bps', 'notes'];
  const csvCell = value => {
    let textValue = String(value ?? '');
    if (typeof value === 'string' && /^[\s]*[=+@-]/.test(value)) textValue = "'" + textValue;
    return '"' + textValue.replaceAll('"', '""') + '"';
  };
  return [columns.join(','), ...rows.map(row => columns.map(key => csvCell(row[key])).join(','))].join('\r\n') + '\r\n';
}
