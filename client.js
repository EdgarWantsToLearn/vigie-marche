const $ = id => document.getElementById(id);
const tabs = [...document.querySelectorAll('[data-kind]')];
const count = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 4 });
const usd = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 });
const date = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const filingDate = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'America/New_York' });
const filingTime = new Intl.DateTimeFormat('fr-FR', { hour: '2-digit', minute: '2-digit', timeZone: 'America/New_York' });
const names = { P: 'Achat', S: 'Vente', A: 'Attribution', F: 'Retenue', M: 'Exercice', G: 'Don', D: 'Cession à l’émetteur', C: 'Conversion', J: 'Autre opération' };
const amount = row => ['P', 'S'].includes(row.code) && row.shares !== null && row.price !== null ? row.shares * row.price : null;
const normalize = text => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
let entries = /* ARCHIVE_DATA */;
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
  const timestamp = new Date(row.published);
  const published = node('td', filingDate.format(timestamp));
  published.append(node('small', filingTime.format(timestamp) + ' NY'));
  const issuer = document.createElement('td');
  issuer.append(node('strong', row.ticker || '—', 'ticker'), node('small', row.issuer));
  const owner = node('td', row.owner);
  owner.append(node('small', row.role));
  const operation = document.createElement('td');
  const tone = { P: ' buy', S: ' sell' }[row.code] ?? '';
  operation.append(node('span', names[row.code] ?? 'Autre opération', 'pill' + tone));
  const quantity = node('td', row.shares === null ? '—' : count.format(row.shares), 'number');
  const total = amount(row);
  const estimate = node('td', total === null ? '—' : usd.format(total), 'number');
  if (total !== null) estimate.title = count.format(row.price) + ' USD par titre';
  const execution = node('td', date.format(new Date(row.date + 'T12:00:00Z')));
  const source = document.createElement('td');
  const link = node('a', 'Form ' + row.form, 'source');
  link.href = row.source;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.setAttribute('aria-label', 'Dépôt SEC de ' + row.owner + ' pour ' + row.issuer);
  source.append(link);
  tr.append(published, issuer, owner, operation, quantity, estimate, execution, source);
  return tr;
}

function render() {
  const query = normalize($('query').value.trim());
  const filtered = entries.filter(row => {
    const matchesKind = kind === 'all' || row.code === kind || (kind === 'other' && !['P', 'S'].includes(row.code));
    const matchesOwner = $('owner').value === 'all' || row.major;
    return matchesKind && matchesOwner && normalize([row.ticker, row.issuer, row.owner].join(' ')).includes(query);
  });
  if ($('order').value === 'amount') filtered.sort((a, b) => (amount(b) ?? -1) - (amount(a) ?? -1));
  $('deposits').textContent = count.format(new Set(entries.map(row => row.accession)).size);
  $('buys').textContent = count.format(entries.filter(row => row.code === 'P').length);
  $('sales').textContent = count.format(entries.filter(row => row.code === 'S').length);
  $('major').textContent = count.format(new Set(entries.filter(row => row.major).map(row => row.owner)).size);
  $('count').textContent = count.format(filtered.length) + ' / ' + count.format(entries.length) + ' opérations';
  if (filtered.length) {
    $('rows').replaceChildren(...filtered.map(tableRow));
  } else {
    const row = document.createElement('tr');
    const cell = node('td', 'Aucune opération pour ces critères.', 'empty');
    cell.colSpan = 8;
    row.append(cell);
    $('rows').replaceChildren(row);
  }
}

async function update() {
  if (pending) return;
  pending = true;
  $('refresh').disabled = true;
  try {
    const result = await fetch('/api/transactions', { cache: 'no-store', signal: AbortSignal.timeout(25000) });
    if (!result.ok) throw new Error('Flux indisponible');
    const data = await result.json();
    if (!Array.isArray(data.rows)) throw new Error('Flux indisponible');
    entries = data.rows;
    const live = !data.archive && !data.stale && !data.failures;
    $('state').dataset.live = String(live);
    $('state-label').textContent = data.archive ? 'Archives' : data.stale ? 'Flux indisponible' : data.failures ? 'Flux partiel' : 'Flux EDGAR';
    const checked = data.checkedAt ? new Date(data.checkedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '';
    $('recency').textContent = data.archive ? 'Flux indisponible · Dépôts d’archives vérifiés' : 'Dernière vérification · ' + checked + ' · Dépôts en heure de New York';
  } catch {
    $('state').dataset.live = 'false';
    $('state-label').textContent = 'Flux indisponible';
    $('recency').textContent = 'Dernières données disponibles · Dépôts en heure de New York';
  } finally {
    pending = false;
    $('refresh').disabled = false;
    render();
  }
}

tabs.forEach(button => button.addEventListener('click', () => {
  kind = button.dataset.kind;
  tabs.forEach(tab => tab.setAttribute('aria-pressed', String(tab === button)));
  render();
}));
$('query').addEventListener('input', render);
$('owner').addEventListener('change', render);
$('order').addEventListener('change', render);
$('refresh').addEventListener('click', update);
$('source-nav').addEventListener('click', () => { $('sources').open = true; });
render();
if (location.protocol === 'file:') {
  $('state-label').textContent = 'Archives';
  $('recency').textContent = 'Aperçu local · Dépôts d’archives vérifiés';
  $('refresh').hidden = true;
} else {
  $('recency').textContent = 'Dépôts d’archives vérifiés · Connexion à EDGAR en cours';
  update();
  setInterval(() => { if (!document.hidden) update(); }, 30_000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) update(); });
}
