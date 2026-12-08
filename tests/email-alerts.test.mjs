import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createEmailAlerts, createResendSender } from '../email-alerts.mjs';
import { openHistoryDatabase } from '../local-storage.mjs';
import { saveDisclosures } from '../history-store.mjs';

const origin = 'http://127.0.0.1:4178';
const email = 'reader@example.test';
const issuer = 'WENDEL';
const watch = { market: 'FR', issuer, side: 'P', minimum: 0, currency: 'EUR', since: 0 };
const epoch = Date.parse('2026-12-08T17:00:00Z');

function fixture(t) {
  const folder = mkdtempSync(join(tmpdir(), 'vigie-email-'));
  const database = openHistoryDatabase(folder);
  t.after(() => {
    database.close();
    rmSync(folder, { recursive: true, force: true });
  });
  return database;
}

function request(token, action, settings = {}, from = origin) {
  return new Request(origin + '/api/email-alerts', {
    method: action ? 'POST' : 'GET',
    headers: {
      Authorization: 'Bearer ' + token,
      ...(action && { Origin: from, 'Content-Type': 'application/json' }),
    },
    ...(action && { body: JSON.stringify({ action, ...settings }) }),
  });
}

function trade(index, code, publishedAt, extra = {}) {
  const accession = '2026DD123456';
  return {
    id: accession + ':' + index, accession, market: 'FR', issuer, leadership: true, isShare: true,
    published: new Date(publishedAt).toISOString(), code, owner: 'Un administrateur',
    price: 90, shares: 100, currency: 'EUR', ...extra,
  };
}

test('email filters, direct links, time to acceptance and deduplication survive a delivery restart', async t => {
  const database = fixture(t);
  const token = randomUUID();
  let time = epoch;
  const deliveries = [];
  const send = async (message, key) => { deliveries.push({ ...message, key }); return 'provider-message'; };
  const makeAlerts = () => createEmailAlerts(database, { send, baseUrl: origin, now: () => time });
  let alerts = makeAlerts();
  assert.equal((await alerts.response(request(token, 'enable', { email, watches: [watch] }))).status, 200);
  const publishedAt = epoch + 10_000;
  await saveDisclosures(database, 'FR', [
    trade(0, 'P', publishedAt), trade(1, 'S', publishedAt), trade(2, 'P', epoch - 10_000),
  ]);
  time = epoch + 70_000;
  await Promise.all([alerts.deliver(), makeAlerts().deliver()]);
  assert.equal(deliveries.length, 1);
  assert.equal(deliveries[0].to, email);
  assert.match(deliveries[0].text, /#declaration\/FR\/2026DD123456%3A0/);
  assert.match(deliveries[0].text, /#suivi/);
  assert.equal((await (await alerts.response(request(token))).json()).lastSent.delayMs, 60_000);

  alerts = makeAlerts();
  await alerts.deliver();
  assert.equal(deliveries.length, 1);
  await alerts.response(request(token, 'sync', { watches: [{ ...watch, side: 'S' }] }));
  time += 60_000;
  await saveDisclosures(database, 'FR', [trade(3, 'S', time, { approximateTime: true })]);
  time += 10_000;
  await alerts.deliver();
  assert.equal(deliveries.length, 2);
  assert.match(deliveries[1].text, /%3A3/);
  assert.equal((await (await alerts.response(request(token))).json()).lastSent.delayMs, null);
  const disabled = await (await alerts.response(request(token, 'disable'))).json();
  assert.equal(disabled.active, false);
  await saveDisclosures(database, 'FR', [trade(4, 'S', time + 1_000)]);
  time += 30_000;
  await alerts.deliver();
  assert.equal(deliveries.length, 2);
});

test('retried deliveries keep their provider key and rejected cross-origin writes change nothing', async t => {
  const database = fixture(t);
  const token = randomUUID();
  let time = epoch;
  const attempts = [];
  const alerts = createEmailAlerts(database, { baseUrl: origin, now: () => time, send: async (message, key) => {
    attempts.push({ message, key });
    if (attempts.length === 1) throw new Error('Temporary outage');
    return 'accepted';
  } });
  assert.equal((await alerts.response(request(token, 'enable', { email, watches: [watch] }, 'https://other.invalid'))).status, 403);
  assert.equal((await (await alerts.response(request(token))).json()).active, false);
  await alerts.response(request(token, 'enable', { email, watches: [{ ...watch, side: 'all' }] }));
  time += 1_000;
  await saveDisclosures(database, 'FR', [trade(0, 'P', time), trade(1, 'S', time)]);
  time += 10_000;
  await alerts.deliver();
  await alerts.deliver();
  assert.equal(attempts.length, 2);
  time += 120_000;
  await alerts.deliver();
  assert.equal(attempts.length, 3);
  assert.deepEqual(attempts[2], attempts[0]);
});

test('Resend transport sends the server credential and delivery key only to the configured endpoint', async () => {
  assert.equal(createResendSender({}), null);
  const send = createResendSender({
    VIGIE_EMAIL_API_KEY: 'test-key', VIGIE_EMAIL_FROM: 'Vigie <vigie@example.test>',
  }, async (url, init) => {
    assert.equal(url, 'https://api.resend.com/emails');
    assert.equal(init.headers.Authorization, 'Bearer test-key');
    assert.equal(init.headers['Idempotency-Key'], 'vigie-test-key');
    assert.deepEqual(JSON.parse(init.body), {
      from: 'Vigie <vigie@example.test>', to: [email], subject: 'Test', text: 'Message',
    });
    return Response.json({ id: '1' });
  });
  assert.equal(await send({ to: email, subject: 'Test', text: 'Message' }, 'vigie-test-key'), '1');
});
