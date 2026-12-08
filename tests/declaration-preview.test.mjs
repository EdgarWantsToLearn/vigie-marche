import assert from 'node:assert/strict';
import test from 'node:test';
import { declarationPreview } from '../declaration-preview.mjs';
import { declarationFromSharePath, declarationShareUrl } from '../declaration.mjs';

const origin = 'https://vigie.example.test';
const accession = '2026DD1137000';
const issuer = 'Société & Cie <Test> "Marché"';
const rows = [
  { accession, id: accession + ':0', issuer, code: 'P', isShare: true, published: '2026-12-07T23:40:00Z' },
  { accession, id: accession + ':1', issuer, code: 'S', isShare: true, published: '2026-12-09T15:40:00Z' },
];
const db = {
  prepare() {
    return { bind: () => ({ first: () => ({ payload: JSON.stringify(rows) }) }) };
  },
};
const page = '<html><head><title>Vigie Marché</title><!-- DECLARATION_PREVIEW --></head></html>';
const assetPath = '/assets/declaration-preview.png';
const request = (id, method) => new Request(declarationShareUrl(origin, 'FR', id), { method });

test('each operation of a deposit has its own server-rendered share preview', async () => {
  const purchase = await declarationPreview(request(rows[0].id), db, page, assetPath);
  const sale = await declarationPreview(request(rows[1].id), db, page, assetPath);
  assert.equal(purchase.status, 200);
  assert.match(purchase.headers.get('Content-Type'), /^text\/html/);
  const firstHtml = await purchase.text();
  const secondHtml = await sale.text();
  assert.match(firstHtml, /og:title" content="Société &amp; Cie &lt;Test&gt; &quot;Marché&quot; · Achat · 8 déc\. 2026"/);
  assert.match(secondHtml, /og:title" content="[^"]+ · Vente · 9 déc\. 2026"/);
  assert.match(firstHtml, /og:image" content="https:\/\/vigie\.example\.test\/assets\/declaration-preview\.png"/);
  assert.match(secondHtml, /og:url" content="https:\/\/vigie\.example\.test\/declaration\/FR\/2026DD1137000%3A1"/);
  assert.doesNotMatch(firstHtml, /<Test>/);
});

test('share links drop page search and the old fragment and keep the exact row', () => {
  const href = declarationShareUrl(origin + '/?origine=alerte#ancien', 'FR', rows[1].id);
  assert.equal(href, origin + '/declaration/FR/2026DD1137000%3A1');
  assert.deepEqual(declarationFromSharePath(new URL(href).pathname), { market: 'FR', accession, id: rows[1].id });
  assert.equal(declarationFromSharePath('/declaration/FR/2026DD1137000%ZZ'), null);
});

test('an unknown operation never uses the preview of its sibling', async () => {
  const missing = await declarationPreview(request(accession + ':99'), db, page, assetPath);
  assert.equal(missing.status, 404);
  const head = await declarationPreview(request(rows[1].id, 'HEAD'), db, page, assetPath);
  assert.equal(head.status, 200);
  assert.equal(await head.text(), '');
  const filing = await declarationPreview(request(accession), db, page, assetPath);
  assert.match(await filing.text(), /og:title" content="[^"]+ · Déclaration AMF · 9 déc\. 2026"/);
});
