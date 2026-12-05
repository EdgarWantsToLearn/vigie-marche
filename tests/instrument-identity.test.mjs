import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveInstrument } from '../instrument-identity.mjs';
import { readTransactions } from '../edgar.mjs';

test('resolves an AMF ISIN to its verified Paris quotation', () => {
  const resolved = resolveInstrument({ isin: ' fr0000130809 ', mic: 'XPAR' });
  assert.equal(resolved.status, 'verified');
  assert.equal(resolved.instrument.yahooSymbol, 'GLE.PA');
  assert.equal(resolved.instrument.currency, 'EUR');
  assert.equal(resolveInstrument({ isin: 'FR0000130809', mic: 'XMIL' }).status, 'conflict');
  assert.equal(resolveInstrument({ isin: 'FR0000130809', ticker: 'DSY' }).status, 'conflict');
  assert.equal(resolveInstrument({ isin: 'FR0010654087', mic: 'ALXP' }).instrument.yahooSymbol, 'ALTXC.PA');
  assert.equal(resolveInstrument({ isin: 'FR0010654087', mic: 'XPAR' }).status, 'conflict');
});

test('returns no symbol for an unlisted identity, a malformed input or a name alone', () => {
  assert.deepEqual(resolveInstrument({ isin: 'FR0000035305' }), { status: 'unverified' });
  assert.deepEqual(resolveInstrument({ isin: 'FR0000130801' }), { status: 'invalid' });
  assert.deepEqual(resolveInstrument({ isin: ['FR0000130809'] }), { status: 'invalid' });
  assert.deepEqual(resolveInstrument(null), { status: 'invalid' });
  assert.deepEqual(resolveInstrument({ issuer: 'Société Générale' }), { status: 'incomplete' });
});

test('the SEC issuer identifier comes from the issuer block and identifies the stock class', () => {
  const source = `<ownershipDocument>
    <issuer><issuerCik>0001652044</issuerCik><issuerName>ALPHABET INC.</issuerName><issuerTradingSymbol>GOOGL</issuerTradingSymbol></issuer>
    <reportingOwner><rptOwnerCik>123456</rptOwnerCik></reportingOwner>
    <nonDerivativeTransaction>
      <securityTitle><value>Class A Common Stock</value></securityTitle>
      <transactionDate><value>2026-12-02</value></transactionDate>
    </nonDerivativeTransaction>
  </ownershipDocument>`;
  const [trade] = readTransactions(source, { accession: 'demo' });
  assert.equal(trade.issuerCik, '0001652044');
  assert.equal(resolveInstrument(trade).instrument.yahooSymbol, 'GOOGL');
  assert.equal(resolveInstrument({ ...trade, security: 'Class C Capital Stock' }).status, 'conflict');
  assert.equal(resolveInstrument({ ...trade, security: 'Class A stock options' }).status, 'conflict');
  assert.equal(resolveInstrument({ issuerCik: '1652044', ticker: 'GOOGL' }).status, 'incomplete');
  assert.equal(resolveInstrument({ ...trade, issuerCik: '320193' }).status, 'conflict');
});
