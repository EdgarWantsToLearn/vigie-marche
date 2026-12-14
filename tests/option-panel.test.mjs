import test from 'node:test';
import assert from 'node:assert/strict';
import { options } from '../unified-tools-panel.js';

test('option panel displays a result without requesting market data', async () => {
  const previousDocument = globalThis.document;
  const previousFetch = globalThis.fetch;
  globalThis.document = { createElement: name => ({ name, children: [], append(...children) { this.children.push(...children); }, textContent: '' }) };
  globalThis.fetch = () => { throw new Error('market data must not be requested'); };
  const status = { textContent: '' };
  const result = { replaceChildren(...children) { this.children = children; } };
  try {
    await options(new Map([['kind', 'call'], ['spot', '100'], ['strike', '100'], ['days', '30'], ['volatility', '25'], ['rate', '3.5']]), status, result);
    assert.match(status.textContent, /Valorisation terminée/);
    assert.equal(result.children[0].children.length, 6);
  } finally {
    globalThis.document = previousDocument;
    globalThis.fetch = previousFetch;
  }
});
