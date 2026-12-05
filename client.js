const $ = id => document.getElementById(id);
const tabs = [...document.querySelectorAll('[data-kind]')];
const count = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 4 });
const usd = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });
const date = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const feedLabels = { FR: 'AMF', US: 'SEC' };
const feedNodes = { FR: 'amf-state', US: 'state' };
const zones = { FR: ['Europe/Paris', 'Paris'], US: ['America/New_York', 'NY'] };
const filingFormats = Object.fromEntries(Object.entries(zones).map(([market, [timeZone, city]]) => [market, {
  day: new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', timeZone }),
  time: new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone }),
  city,
}]));
const names = { P: 'Achat', S: 'Vente', A: 'Attribution', F: 'Retenue', M: 'Exercice', G: 'Don', D: 'Cession à l’émetteur', C: 'Conversion', J: 'Autre opération' };
const amount = row => ['P', 'S'].includes(row.code) && row.shares !== null && row.price !== null ? row.shares * row.price : null;
const normalize = text => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const archiveEntries = /* ARCHIVE_DATA */;
const feeds = { FR: [], US: archiveEntries };
let kind = 'all';
let pending = false;

function node(tag, value, className) {
  const element = document.createElement(tag);
  element.textContent = value;
  if (className) element.className = className;
  return element;
}

function tableRow(row) {
  const tr = document.createElement('tr');
  const isAmf = row.market === 'FR';
  const format = filingFormats[isAmf ? 'FR' : 'US'];
  const timestamp = new Date(row.published);
  const published = node('td', format.day.format(timestamp));
  published.append(node('small', format.time.format(timestamp) + ' ' + format.city));
  const issuer = document.createElement('td');
  if (isAmf) issuer.append(node('strong', row.issuer), node('small', row.accession));
  else issuer.append(node('strong', row.ticker || '—', 'ticker'), node('small', row.issuer));
  const owner = node('td', row.owner || '—', 'sec-only');
  if (row.role) owner.append(node('small', row.role));
  const operation = document.createElement('td');
  const tone = { P: ' buy', S: ' sell' }[row.code] ?? '';
  operation.append(node('span', isAmf ? 'Déclaration de dirigeant' : names[row.code] ?? 'Autre opération', 'pill' + tone));
  const quantity = node('td', row.shares === null ? '—' : count.format(row.shares), 'number sec-only');
  const total = amount(row);
  const estimate = node('td', total === null ? '—' : usd.format(total), 'number sec-only');
  if (total !== null) estimate.title = count.format(row.price) + ' USD par titre';
  const execution = node('td', row.date ? date.format(new Date(row.date + 'T12:00:00Z')) : '—', 'sec-only');
  const source = document.createElement('td');
  const link = node('a', isAmf ? 'Fiche AMF' : 'Form ' + row.form, 'source');
  link.href = row.source;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.setAttribute('aria-label', isAmf ? 'Fiche AMF ' + row.accession + ' pour ' + row.issuer : 'Dépôt SEC de ' + row.owner + ' pour ' + row.issuer);
  source.append(link);
  tr.append(published, issuer, owner, operation, quantity, estimate, execution, source);
  return tr;
}

function render() {
  const market = $('market').value;
  const isFrance = market === 'FR';
  $('board').dataset.market = market;
  $('stats').dataset.market = market;
  $('amf-note').hidden = market === 'US';
  const entries = market === 'all' ? [...feeds.FR, ...feeds.US] : feeds[market];
  const query = normalize($('query').value.trim());
  const filtered = entries.filter(row => {
    const matchesKind = isFrance || kind === 'all' || row.code === kind || (kind === 'other' && !['P', 'S', 'notice'].includes(row.code));
    const matchesOwner = isFrance || $('owner').value === 'all' || row.major;
    return matchesKind && matchesOwner && normalize([row.ticker, row.issuer, row.owner, row.accession].join(' ')).includes(query);
  });
  const newestFirst = (a, b) => Date.parse(b.published) - Date.parse(a.published);
  if (!isFrance && $('order').value === 'amount') filtered.sort((a, b) => ((amount(b) ?? -1) - (amount(a) ?? -1)) || newestFirst(a, b));
  else filtered.sort(newestFirst);
  $('deposits').textContent = count.format(new Set(entries.map(row => row.accession)).size);
  $('buys').textContent = isFrance ? '—' : count.format(entries.filter(row => row.code === 'P').length);
  $('sales').textContent = isFrance ? '—' : count.format(entries.filter(row => row.code === 'S').length);
  $('major').textContent = isFrance ? '—' : count.format(new Set(entries.filter(row => row.major).map(row => row.owner)).size);
  $('count').textContent = count.format(filtered.length) + ' / ' + count.format(entries.length) + ' entrées';
  if (filtered.length) {
    $('rows').replaceChildren(...filtered.map(tableRow));
  } else {
    const row = document.createElement('tr');
    const cell = node('td', !entries.length && isFrance ? 'Aucune déclaration AMF disponible pour le moment.' : 'Aucune entrée pour ces critères.', 'empty');
    cell.colSpan = isFrance ? 4 : 8;
    row.append(cell);
    $('rows').replaceChildren(row);
  }
}

function setStatus(market, message, live = false) {
  const nodeId = feedNodes[market];
  $(nodeId).dataset.live = String(live);
  $(nodeId + '-label').textContent = feedLabels[market] + ' · ' + message;
}

async function updateMarket(market) {
  try {
    const result = await fetch('/api/transactions/' + market.toLowerCase(), { cache: 'no-store', signal: AbortSignal.timeout(25000) });
    if (!result.ok) throw new Error('Flux indisponible');
    const data = await result.json();
    if (!Array.isArray(data.rows)) throw new Error('Flux indisponible');
    feeds[market] = data.rows;
    const live = !data.archive && !data.stale && !data.failures;
    setStatus(market, data.archive ? 'Archives' : data.stale ? 'Dernier lot reçu' : data.failures ? 'Flux partiel' : 'Flux actif', live);
  } catch {
    setStatus(market, 'Flux indisponible');
  } finally {
    render();
  }
}

async function update() {
  if (pending) return;
  pending = true;
  $('refresh').disabled = true;
  try {
    await Promise.all(['FR', 'US'].map(updateMarket));
    $('recency').textContent = 'Vérification à ' + new Date().toLocaleTimeString('fr-FR') + ' (heure locale)';
  } finally {
    pending = false;
    $('refresh').disabled = false;
  }
}

tabs.forEach(button => button.addEventListener('click', () => {
  kind = button.dataset.kind;
  tabs.forEach(tab => tab.setAttribute('aria-pressed', String(tab === button)));
  render();
}));
$('query').addEventListener('input', render);
$('market').addEventListener('change', render);
$('owner').addEventListener('change', render);
$('order').addEventListener('change', render);
$('refresh').addEventListener('click', update);
$('source-nav').addEventListener('click', () => { $('sources').open = true; });
render();
if (location.protocol === 'file:') {
  setStatus('US', 'Archives');
  setStatus('FR', 'Disponible sur le site en ligne');
  $('recency').textContent = 'Aperçu local · Dépôts d’archives vérifiés';
  $('refresh').hidden = true;
} else {
  $('recency').textContent = 'Connexion aux sources en cours';
  update();
  setInterval(() => { if (!document.hidden) update(); }, 30_000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) update(); });
}
