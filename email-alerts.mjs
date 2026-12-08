import { createHash } from 'node:crypto';
import { declarationReference, declarationUrl } from './declaration.mjs';
import { companyKey, matchingAlerts, withoutReplacedDuplicates } from './history.mjs';
import { parseWatchSnapshot } from './watch-import.mjs';

const day = 86_400_000;
const providerRetryWindow = 23 * 3_600_000;
const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const json = (body, status = 200) => Response.json(body, { status, headers });
const digest = value => createHash('sha256').update(value).digest('hex');
const dates = {
  FR: new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Europe/Paris' }),
  US: new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/New_York' }),
};
const dayFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: 'UTC' });

export function createResendSender(env, fetcher = fetch) {
  const { VIGIE_EMAIL_API_KEY: key, VIGIE_EMAIL_FROM: from } = env;
  if (!key?.trim() || !from?.trim()) return null;

  return async ({ to, subject, text }, idempotencyKey) => {
    const response = await fetcher('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify({ from, to: [to], subject, text }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error('Envoi e-mail refusé (' + response.status + ')');
    const { id } = await response.json();
    if (!id) throw new Error('Envoi e-mail non confirmé');
    return id;
  };
}

async function readBody(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength;
    if (size > 1_500_000) throw new Error('Requête trop volumineuse');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function watchRules(input, stored, time) {
  const watches = parseWatchSnapshot({
    schema_version: 1, source: 'vigie-marche-mon-suivi', records: { watches: input },
  });
  const previous = new Map(stored.map(watch => [companyKey(watch.market, watch.issuer), watch]));
  return [...new Map(watches.map(({ market, issuer, side, minimum, currency }) => {
    const key = companyKey(market, issuer);
    const before = previous.get(key);
    const unchanged = before?.side === side && before?.minimum === minimum && before?.currency === currency;
    return [key, { market, issuer, side, minimum, currency, since: unchanged ? before.since : time }];
  })).values()];
}

function emailContent(row, market, published, baseUrl) {
  const action = row.code === 'P' ? 'Achat' : 'Vente';
  const date = row.approximateTime ? dayFormat.format(published) : dates[market].format(published);
  return {
    subject: 'Vigie Marché · ' + action + ' · ' + row.issuer.replace(/[\r\n]+/g, ' '),
    text: [
      action + ' d’actions déclaré pour ' + row.issuer + '.',
      row.owner ? 'Déclarant : ' + row.owner : '',
      'Publication ' + (market === 'FR' ? 'AMF' : 'SEC') + ' : ' + date,
      '',
      'Voir la déclaration : ' + declarationUrl(baseUrl, market, row.id, 'email'),
      'Gérer ou désactiver les alertes : ' + new URL('#suivi', baseUrl).href,
    ].join('\n'),
  };
}

export function createEmailAlerts(db, { send, baseUrl, now = Date.now }) {
  const subscription = db.prepare('SELECT email, watches FROM vigie_email_subscriptions WHERE token = ?1');
  const save = db.prepare(`INSERT INTO vigie_email_subscriptions (token, email, watches, origin) VALUES (?1, ?2, ?3, ?4)
    ON CONFLICT(token) DO UPDATE SET email = excluded.email, watches = excluded.watches, origin = excluded.origin`);
  const remove = db.prepare('DELETE FROM vigie_email_subscriptions WHERE token = ?1');
  const subscriptions = db.prepare('SELECT token, email, watches, origin FROM vigie_email_subscriptions');
  const recent = db.prepare('SELECT market, payload FROM vigie_disclosures WHERE published >= ?1 ORDER BY published DESC');
  const insert = db.prepare(`INSERT INTO vigie_email_deliveries (id, email_hash, subject, body, published_at, attempted_at, retry_at)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6) ON CONFLICT(id) DO NOTHING`);
  const claim = db.prepare(`UPDATE vigie_email_deliveries SET retry_at = ?2
    WHERE id = ?1 AND sent_at IS NULL AND retry_at <= ?3 AND attempted_at > ?4 RETURNING subject, body`);
  const accepted = db.prepare('UPDATE vigie_email_deliveries SET sent_at = ?2 WHERE id = ?1');
  const last = db.prepare(`SELECT sent_at, sent_at - published_at AS delay_ms FROM vigie_email_deliveries
    WHERE email_hash = ?1 AND sent_at IS NOT NULL ORDER BY sent_at DESC LIMIT 1`);
  let delivering = false;

  function status(saved) {
    const receipt = saved ? last.bind(digest(saved.email)).first() : null;
    return {
      configured: Boolean(send), active: Boolean(saved),
      email: saved?.email ?? '',
      lastSent: receipt ? { at: new Date(receipt.sent_at).toISOString(), delayMs: receipt.delay_ms } : null,
    };
  }

  async function response(request) {
    const url = new URL(request.url);
    if (url.pathname !== '/api/email-alerts') return null;
    if (!['GET', 'POST'].includes(request.method)) return json({ error: 'method_not_allowed' }, 405);

    const authorization = request.headers.get('Authorization');
    const token = authorization?.match(/^Bearer ([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/)?.[1];
    if (request.method === 'GET') return json(status(token && subscription.bind(token).first()));
    if (request.headers.get('Origin') !== url.origin) return json({ error: 'invalid_origin' }, 403);
    if (!token) return json({ error: 'invalid_token' }, 400);
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') ?? '')) {
      return json({ error: 'json_required' }, 415);
    }

    let payload;
    try { payload = await readBody(request); }
    catch { return json({ error: 'invalid_body' }, 400); }
    if (payload?.action === 'disable') {
      remove.bind(token).run();
      return json(status());
    }

    if (payload?.action !== 'enable' && payload?.action !== 'sync') return json({ error: 'invalid_action' }, 400);
    const saved = subscription.bind(token).first();
    if (payload.action === 'sync' && !saved) return json(status());
    if (!send && payload.action === 'enable') return json({ error: 'email_not_configured' }, 503);
    const address = payload.action === 'sync' ? saved.email : payload.email;
    const email = typeof address === 'string' ? address.trim().toLowerCase() : '';
    if (email.length > 254 || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)) {
      return json({ error: 'invalid_email' }, 400);
    }

    let rules;
    try { rules = watchRules(payload.watches, saved?.email === email ? JSON.parse(saved.watches) : [], now()); }
    catch { return json({ error: 'invalid_watches' }, 400); }
    save.bind(token, email, JSON.stringify(rules), url.origin).run();
    return json(status({ email }));
  }

  async function deliver() {
    if (!send || delivering) return;
    delivering = true;
    try {
      const active = subscriptions.bind().all().results;
      if (!active.length) return;
      const rows = withoutReplacedDuplicates(recent.bind(new Date(now() - 7 * day).toISOString()).all().results
        .flatMap(({ market, payload }) => JSON.parse(payload).map(row => ({ ...row, market }))));
      for (const subscriber of active) {
        const { token, email, watches } = subscriber;
        const emailHash = digest(email);
        for (const { row } of matchingAlerts(JSON.parse(watches), rows)) {
          const time = now();
          const published = Date.parse(row.published);
          if (!Number.isFinite(published) || published > time || !declarationReference(row.market, row.id)) continue;
          const current = subscription.bind(token).first();
          if (!current || current.email !== email || current.watches !== watches) break;

          const id = 'vigie-' + digest(JSON.stringify([emailHash, row.market, row.id]));
          const message = emailContent(row, row.market, published, baseUrl ?? subscriber.origin);
          insert.bind(id, emailHash, message.subject, message.text, row.approximateTime ? null : published, time).run();
          // The lease covers the provider timeout and bounds retries to its idempotency window.
          const queued = claim.bind(id, time + 60_000, time, time - providerRetryWindow).first();
          if (!queued) continue;
          try {
            await send({ to: email, subject: queued.subject, text: queued.body }, id);
            accepted.bind(id, now()).run();
          } catch {
            // The same content and provider key will be retried after the lease.
          }
        }
      }
    } finally {
      delivering = false;
    }
  }

  return { response, deliver };
}
