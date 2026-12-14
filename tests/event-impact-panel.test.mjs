import test from 'node:test';
import assert from 'node:assert/strict';
import { impactHorizonLabel, impactValueLines, renderPublicationImpact } from '../event-impact-panel.js';

test('impact labels distinguish stock return from benchmark gap in points', () => {
  assert.deepEqual(impactValueLines({ stock: 1.8, excess: -1.08 }, 'CAC 40'),
    ['Titre +1,80 %', 'Écart au CAC 40 −1,08 points']);
});

test('impact labels distinguish pending horizons from missing quotes', () => {
  assert.equal(impactHorizonLabel('pending'), 'En attente');
  assert.equal(impactHorizonLabel('missing'), 'Cours manquant');
});

test('publication impact distinguishes a verified title without filings from an unknown title', async () => {
  const status = { textContent: '' };
  const body = { replaceChildren() {} };
  const previousDocument = globalThis.document;
  globalThis.document = { getElementById: id => id === 'company-impact-status' ? status : body };
  try {
    await renderPublicationImpact({ yahooSymbol: 'AAPL' }, [], 'US');
    assert.match(status.textContent, /Titre vérifié.*Aucune déclaration/);
    await renderPublicationImpact(null, [], 'US');
    assert.match(status.textContent, /Aucun titre vérifié/);
  } finally {
    globalThis.document = previousDocument;
  }
});

test('publication table renders owner, two-line returns and pending horizons', async () => {
  class Element {
    constructor(name) { this.name = name; this.children = []; this.textContent = ''; }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children = children; }
  }
  const status = new Element('p');
  const body = new Element('tbody');
  const previousDocument = globalThis.document;
  const previousFetch = globalThis.fetch;
  globalThis.document = {
    getElementById: id => id === 'company-impact-status' ? status : body,
    createElement: name => new Element(name),
  };
  const bars = ['2026-01-02', '2026-01-03', '2026-01-04'].map((timestamp, i) => ({ timestamp, close: 100 + i }));
  globalThis.fetch = async url => ({ ok: true, json: async () => url.startsWith('/api/company-market')
    ? { symbol: 'AAPL', source: 'yahoo_finance', bars }
    : { symbol: 'SPY', source: 'yahoo_finance', bars } });
  try {
    await renderPublicationImpact({ yahooSymbol: 'AAPL', issuerCik: '1', ticker: 'AAPL' }, [
      { id: 'one', accession: 'acc', published: '2026-01-02', date: '2026-01-01', code: 'P', owner: 'Alice' },
    ], 'US');
    assert.equal(body.children.length, 1);
    const row = body.children[0];
    assert.equal(row.children[1].textContent, 'Alice');
    assert.match(row.children[5].children[0].textContent, /^Titre /);
    assert.match(row.children[5].children[1].textContent, /^Écart au S&P 500/);
    assert.equal(row.children[6].textContent, 'En attente');
  } finally {
    globalThis.document = previousDocument;
    globalThis.fetch = previousFetch;
  }
});
