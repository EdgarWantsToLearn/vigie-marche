import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addJournalTrade, emptyPortfolio, journalCsv, loadPortfolio, mergeFinanceSnapshot, parseFinanceSnapshot, removePosition,
  replacePosition, savePortfolio, valuationRequest,
} from '../portfolio-local.mjs';

const position = {
  id: 1, ticker: 'AAPL', quantity: 3, buy_price: 172, buy_currency: null,
  buy_date: '2024-01-12', notes: '<b>DCA</b>', added_at: '2024-01-15 12:45:00',
};
const makeSnapshot = (positions = [position, { ...position, id: 2 }]) => JSON.stringify({
  schema_version: 1, source: 'finance-dashboard',
  records: {
    positions,
    favorites: [{ id: 1, ticker: 'AAPL', name: 'Apple' }],
    price_alerts: [{ id: 1, ticker: 'AAPL', condition: 'above', price: 180, active: 0 }],
  },
});

test('import preview and merge preserve distinct lots and inactive alerts and are idempotent', () => {
  const parsed = parseFinanceSnapshot(makeSnapshot());
  const first = mergeFinanceSnapshot(emptyPortfolio(), parsed);
  assert.deepEqual(first.added, { favorites: 1, price_alerts: 1, positions: 2, trades: 0 });
  assert.equal(first.state.price_alerts[0].active, 0);
  assert.equal(first.state.positions[0].buy_currency, null);
  assert.notEqual(first.state.positions[0].id, first.state.positions[1].id);
  assert.deepEqual(mergeFinanceSnapshot(first.state, parsed).added, { favorites: 0, price_alerts: 0, positions: 0, trades: 0 });
});

test('CRUD persists local positions with user-specified currencies and keeps removed imports removed', () => {
  const parsed = parseFinanceSnapshot(makeSnapshot());
  const { state } = mergeFinanceSnapshot(emptyPortfolio(), parsed);
  const id = state.positions[0].id;
  const updated = replacePosition(state, { ...position, buy_currency: 'USD' }, id);
  assert.equal(updated.positions[0].buy_currency, 'USD');
  assert.equal(updated.positions[0].notes, '<b>DCA</b>');
  const deleted = removePosition(updated, id);
  assert.equal(mergeFinanceSnapshot(deleted, parsed).state.positions.length, 1);
  const added = replacePosition(deleted, { ...position, buy_currency: 'GBX', ticker: 'vod.l' });
  assert.equal(added.positions.at(-1).buy_currency, 'GBp');
  assert.equal(added.positions.at(-1).ticker, 'VOD.L');
  const storage = {
    data: new Map(),
    getItem(key) { return this.data.get(key) ?? null; },
    setItem(key, value) { this.data.set(key, value); },
  };
  assert.deepEqual(loadPortfolio(storage), emptyPortfolio());
  savePortfolio(storage, added);
  assert.deepEqual(loadPortfolio(storage), added);
});

test('unsupported provider symbols remain visible but are not sent as guessed quotes', () => {
  const { state } = mergeFinanceSnapshot(emptyPortfolio(), parseFinanceSnapshot(makeSnapshot([{ ...position, ticker: 'BRK/A' }])));
  assert.equal(state.positions[0].ticker, 'BRK/A');
  assert.equal(valuationRequest(state)[0].ticker, null);
  assert(!('notes' in valuationRequest(state)[0]));
});

test('rejects malformed or wrong-version records before a local write', () => {
  assert.throws(() => parseFinanceSnapshot(makeSnapshot([position, position])), /double/);
  assert.throws(() => parseFinanceSnapshot(makeSnapshot([{ ...position, quantity: '3' }])), /quantité/);
  assert.throws(() => parseFinanceSnapshot(makeSnapshot([{ ...position, buy_date: '2024-02-31' }])), /Date/);
  assert.throws(() => parseFinanceSnapshot('{"schema_version":2}'), /v1/);
  assert.throws(() => replacePosition(emptyPortfolio(), position), /devise/);
});

test('imported journal entries deduplicate and CSV preserves notes and execution fields', () => {
  const snapshot = JSON.parse(makeSnapshot());
  const trade = { id: 8, ticker: 'AAPL', side: 'sell', quantity: 3, exec_price: 95,
    exec_date: '2024-01-02', vwap: 100, slippage_bps: 500, notes: '=A1,"note"' };
  snapshot.records.trades = [trade];
  const parsed = parseFinanceSnapshot(JSON.stringify(snapshot));
  const merged = mergeFinanceSnapshot(emptyPortfolio(), parsed);
  assert.equal(merged.added.trades, 1);
  assert.equal(mergeFinanceSnapshot(merged.state, parsed).added.trades, 0);
  assert.equal(merged.state.trades[0].slippage_bps, 500);
  const updated = addJournalTrade(merged.state, { ...trade, side: 'buy' });
  assert.equal(updated.trades.at(-1).slippage_bps, -500);
  const csv = journalCsv(updated.trades);
  assert.match(csv, /ticker,side,quantity,exec_price,exec_date,vwap,slippage_bps,notes/);
  assert(csv.includes('"\'=A1,""note"""'));
});
