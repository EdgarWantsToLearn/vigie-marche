import test from 'node:test';
import assert from 'node:assert/strict';
import { jumpToCompanySection } from '../company-navigation.mjs';

test('company shortcut places keyboard focus at the requested section and scrolls to it', () => {
  const calls = [];
  const target = {
    focus: options => calls.push(['focus', options]),
    scrollIntoView: () => calls.push(['scroll']),
  };
  const document = { getElementById: id => id === 'company-market-title' ? target : null };
  assert.equal(jumpToCompanySection(document, 'company-market-title'), true);
  assert.deepEqual(calls, [['focus', { preventScroll: true }], ['scroll']]);
  assert.equal(jumpToCompanySection(document, 'missing'), false);
});
