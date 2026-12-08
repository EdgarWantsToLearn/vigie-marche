const format = new Intl.NumberFormat('fr-FR');
const storageKey = 'vigie-beta-browser';
const recorded = new Map();
let client;

async function getClientId() {
  const available = await fetch('/api/beta-events', { method: 'HEAD', signal: AbortSignal.timeout(3_000) });
  if (available.status !== 204) return null;
  let browser = localStorage.getItem(storageKey);
  if (!browser) {
    browser = crypto.randomUUID();
    localStorage.setItem(storageKey, browser);
  }
  return browser;
}

export function recordBetaEvent(kind) {
  if (location.protocol === 'file:') return;
  const day = new Date().toISOString().slice(0, 10);
  if (recorded.get(kind) === day) return;
  recorded.set(kind, day);
  client ??= getClientId().catch(() => null);
  client.then(browser => {
    if (!browser) return;
    return fetch('/api/beta-events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ browser, kind }),
      keepalive: true,
    }).then(response => {
      if (!response.ok && recorded.get(kind) === day) recorded.delete(kind);
    });
  }).catch(() => {
    if (recorded.get(kind) === day) recorded.delete(kind);
  });
}

export function startBetaMetrics() {
  const section = document.getElementById('beta-metrics');
  const status = document.getElementById('beta-metrics-status');
  const counts = document.getElementById('beta-metrics-counts');
  async function showSummary() {
    counts.hidden = true;
    status.textContent = 'Chargement des mesures…';
    try {
      const response = await fetch('/api/beta-metrics', { cache: 'no-store', signal: AbortSignal.timeout(5_000) });
      if (!response.ok) throw new Error('Mesures indisponibles');
      const data = await response.json();
      if (!data.enabled) {
        status.textContent = 'Les mesures de la bêta sont désactivées sur ce serveur.';
        return;
      }
      status.textContent = '30 derniers jours. Un navigateur compte une fois par action. Un retour correspond à une visite un autre jour.';
      for (const element of counts.querySelectorAll('[data-metric]')) {
        element.textContent = format.format(data.counts[element.dataset.metric] ?? 0);
      }
      counts.hidden = false;
    } catch {
      status.textContent = 'Les mesures de la bêta sont indisponibles.';
    }
  }

  section.addEventListener('toggle', () => { if (section.open) showSummary(); });
  const visit = () => { if (!document.hidden) recordBetaEvent('visit'); };
  visit();
  document.addEventListener('visibilitychange', visit);
}
