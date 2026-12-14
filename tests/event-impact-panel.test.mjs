import test from 'node:test';
import assert from 'node:assert/strict';
import { renderPublicationImpact } from '../event-impact-panel.js';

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
