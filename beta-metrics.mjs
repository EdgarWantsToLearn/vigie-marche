const kinds = ['visit', 'follow', 'alert-site', 'alert-email', 'share'];
const dayMs = 86_400_000;
const period = 30;
const headers = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' };
const json = (body, status = 200) => Response.json(body, { status, headers });

async function readEvent(request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  let input = '';
  for (let item = await reader.read(); !item.done; item = await reader.read()) {
    if (item.value.byteLength > 256 || input.length + item.value.byteLength > 256) {
      await reader.cancel();
      return null;
    }
    input += new TextDecoder().decode(item.value);
  }
  try { return JSON.parse(input); }
  catch { return null; }
}

export function createBetaMetrics(db, { enabled, now = Date.now }) {
  const insert = db.prepare('INSERT OR IGNORE INTO vigie_beta_events (browser, kind, day) VALUES (?1, ?2, ?3)');
  const prune = db.prepare('DELETE FROM vigie_beta_events WHERE day < ?1');
  const aggregate = db.prepare('SELECT kind, COUNT(DISTINCT browser) AS total FROM vigie_beta_events WHERE day >= ?1 GROUP BY kind');
  const returned = db.prepare(`SELECT COUNT(*) AS total FROM (
    SELECT browser FROM vigie_beta_events WHERE kind = 'visit' AND day >= ?1
    GROUP BY browser HAVING COUNT(*) > 1
  )`);
  let prunedOn;

  return async request => {
    const url = new URL(request.url);
    const isSummary = url.pathname === '/api/beta-metrics';
    if (!isSummary && url.pathname !== '/api/beta-events') return null;
    if (isSummary && request.method !== 'GET') return json({ error: 'method_not_allowed' }, 405);
    if (!enabled) return isSummary ? json({ enabled: false }) : new Response(null, { status: 404, headers });
    if (!isSummary && request.method === 'HEAD') return new Response(null, { status: 204, headers });

    const time = now();
    const day = new Date(time).toISOString().slice(0, 10);
    const start = new Date(time - (period - 1) * dayMs).toISOString().slice(0, 10);
    if (prunedOn !== day) {
      prune.bind(start).run();
      prunedOn = day;
    }

    if (isSummary) {
      const counts = Object.fromEntries(kinds.map(kind => [kind, 0]));
      for (const { kind, total } of aggregate.bind(start).all().results) counts[kind] = total;
      counts.returned = returned.bind(start).first().total;
      return json({ enabled: true, days: period, counts });
    }

    if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
    if (request.headers.get('Origin') !== url.origin) return json({ error: 'invalid_origin' }, 403);
    if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') ?? '')) {
      return json({ error: 'json_required' }, 415);
    }
    const event = await readEvent(request);
    if (!kinds.includes(event?.kind) || typeof event.browser !== 'string' ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(event.browser)) {
      return json({ error: 'invalid_event' }, 400);
    }
    insert.bind(event.browser, event.kind, day).run();
    return new Response(null, { status: 204, headers });
  };
}
