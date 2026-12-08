const $ = id => document.getElementById(id);
const storageKey = 'vigie-marche-email-alerts';
const dateFormat = new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeStyle: 'short' });
const integer = new Intl.NumberFormat('fr-FR');

function delayLabel(milliseconds) {
  if (milliseconds === null) return 'Heure précise de publication indisponible.';
  const seconds = Math.floor(milliseconds / 1_000);
  if (seconds < 60) return integer.format(seconds) + ' s après publication.';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return integer.format(minutes) + ' min après publication.';
  return integer.format(Math.floor(minutes / 60)) + ' h ' + integer.format(minutes % 60) + ' min après publication.';
}

export function createEmailSettings(getWatches) {
  const section = $('watch-email');
  const form = $('watch-email-form');
  const address = $('watch-email-address');
  const enable = $('watch-email-enable');
  const disable = $('watch-email-disable');
  const status = $('watch-email-status');
  const delivery = $('watch-email-delivery');
  let token;
  try { token = localStorage.getItem(storageKey); }
  catch { /* The form will report unavailable storage on activation. */ }

  let profile;
  let synced = '';
  let pending = Promise.resolve();
  const watches = () => getWatches().map(({ market, issuer, side, minimum, currency }) => ({ market, issuer, side, minimum, currency }));

  async function request(action, settings = {}) {
    const body = action ? JSON.stringify({ action, ...settings }) : undefined;
    const response = await fetch('/api/email-alerts', {
      method: action ? 'POST' : 'GET',
      cache: 'no-store',
      headers: {
        ...(body && { 'Content-Type': 'application/json' }),
        ...(token && { Authorization: 'Bearer ' + token }),
      },
      body,
      keepalive: Boolean(body && new TextEncoder().encode(body).byteLength <= 60_000),
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) throw new Error('Réglages e-mail indisponibles');
    return response.json();
  }

  function show(data, resetAddress = false) {
    profile = data;
    form.hidden = !data.configured && !data.active;
    if (resetAddress) address.value = data.email;
    address.disabled = !data.configured;
    enable.disabled = !data.configured;
    enable.textContent = data.active ? 'Enregistrer l’adresse' : 'Activer les alertes e-mail';
    disable.hidden = !data.active;
    status.textContent = !data.configured ? 'Le fournisseur e-mail n’est pas configuré sur ce serveur.'
      : data.active ? 'Alertes e-mail activées.' : 'Alertes e-mail désactivées.';
    delivery.hidden = !data.lastSent;
    if (data.lastSent) {
      delivery.textContent = 'Dernier envoi accepté le ' + dateFormat.format(new Date(data.lastSent.at)) +
        '. ' + delayLabel(data.lastSent.delayMs);
    }
  }

  function queue(work, onError) {
    pending = pending.then(work).catch(() => { status.textContent = onError; });
    return pending;
  }

  async function syncCurrent() {
    if (!profile?.active) return;
    const rules = watches();
    const signature = JSON.stringify(rules);
    if (signature === synced) return;
    show(await request('sync', { watches: rules }));
    synced = signature;
  }

  function refresh(force = false) {
    if (location.protocol === 'file:' || (!section.open && !force)) return;
    return queue(async () => {
      show(await request(), !profile);
      if (profile.active) await syncCurrent();
    }, 'Impossible de charger ou de synchroniser les réglages e-mail.');
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    const email = address.value.trim();
    if (!token) {
      try {
        token = crypto.randomUUID();
        localStorage.setItem(storageKey, token);
      } catch {
        token = null;
        status.textContent = 'Le navigateur doit permettre de retrouver les réglages e-mail pour les activer.';
        return;
      }
    }
    queue(async () => {
      const rules = watches();
      show(await request('enable', { email, watches: rules }), true);
      synced = JSON.stringify(rules);
    }, 'Impossible d’activer ou de modifier les alertes e-mail. Réessaie dans un instant.');
  });

  disable.addEventListener('click', () => {
    queue(async () => {
      show(await request('disable'), true);
      synced = '';
    }, 'Impossible de désactiver les alertes e-mail. Réessaie dans un instant.');
  });

  section.addEventListener('toggle', () => { if (section.open) refresh(); });
  if (location.protocol === 'file:') status.textContent = 'Les alertes e-mail nécessitent le serveur de Vigie Marché.';
  else if (token) refresh(true);

  return {
    refresh,
    sync() {
      if (token) queue(syncCurrent, 'Impossible de synchroniser les réglages e-mail. Ouvre cette section pour réessayer.');
    },
  };
}
