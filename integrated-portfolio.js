import {
  addJournalTrade, currencyCode, exactSymbol, journalCsv, loadPortfolio, localDay, mergeFinanceSnapshot, parseFinanceSnapshot,
  portfolioStorage, removePosition, replacePosition, savePortfolio, valuationRequest,
} from './portfolio-local.mjs';
import { parseWatchSnapshot, previewWatchImport, saveWatchImport, watchImportEvent } from './watch-import.mjs';

function node(tag, value = '', className = '') {
  return Object.assign(document.createElement(tag), { textContent: value, className });
}

function button(text, action) {
  const control = Object.assign(node('button', text, 'button'), { type: 'button' });
  control.addEventListener('click', action);
  return control;
}

function field(label, input) {
  const control = node('label');
  control.append(node('span', label), input);
  return control;
}

function input(type, properties = {}) {
  return Object.assign(node('input', '', 'watch-search'), { type }, properties);
}

const money = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR' });
const decimal = new Intl.NumberFormat('fr-FR', { maximumSignificantDigits: 12 });
const eur = value => Number.isFinite(value) ? money.format(value) : '—';
const number = value => Number.isFinite(value) ? decimal.format(value) : '—';

function makeTable(headers, rows, label = 'Positions du portefeuille') {
  const table = node('table', '', 'portfolio-table');
  const head = node('tr');
  const tbody = node('tbody');
  head.append(...headers.map(label => Object.assign(node('th', label), { scope: 'col' })));
  const thead = node('thead');
  thead.append(head);
  for (const cells of rows) {
    const row = node('tr');
    for (const content of cells) {
      const cell = node('td');
      cell.append(content);
      row.append(cell);
    }
    tbody.append(row);
  }
  table.append(thead, tbody);
  const scroll = node('div', '', 'portfolio-scroll');
  scroll.tabIndex = 0;
  scroll.setAttribute('role', 'region');
  scroll.setAttribute('aria-label', label);
  scroll.append(table);
  return scroll;
}

export function renderIntegratedPortfolio() {
  const mount = document.getElementById('integrated-portfolio');
  if (!mount || mount.dataset.mounted) return;
  mount.dataset.mounted = 'true';
  let state;
  try { state = loadPortfolio(localStorage); }
  catch {
    mount.append(node('p', 'Le portefeuille local est illisible ou inaccessible.', 'watch-empty'));
    return;
  }

  let editingId = null;
  let preview = null;
  let values = null;
  let valuationRun = 0;
  let importRun = 0;

  const status = node('p', '', 'watch-empty');
  status.setAttribute('role', 'status');
  const form = node('form', '', 'portfolio-form');
  const formFields = node('div', '', 'portfolio-fields');
  const ticker = input('text', { required: true, maxLength: 40, placeholder: 'MC.PA' });
  const quantity = input('number', { required: true, min: 1e-12, step: 'any' });
  const price = input('number', { required: true, min: 1e-12, step: 'any' });
  const currency = input('text', { maxLength: 3, placeholder: 'EUR' });
  const day = input('date', { max: localDay(), value: localDay() });
  const notes = input('text', { maxLength: 10000 });
  formFields.append(field('Symbole Yahoo Finance', ticker), field('Quantité', quantity), field('Prix d’achat', price),
    field('Devise du prix d’achat', currency), field('Date d’achat', day), field('Notes', notes));
  const save = Object.assign(node('button', 'Ajouter la position', 'button'), { type: 'submit' });
  const cancel = button('Annuler la modification', () => resetForm());
  cancel.hidden = true;
  const formActions = node('div', '', 'portfolio-actions');
  formActions.append(save, cancel);
  form.append(formFields, formActions);
  const note = node('p', 'Utilisez le symbole Yahoo Finance exact, suffixe de place compris. GBp désigne les pence sterling.', 'watch-empty');
  const positions = node('div');
  const totals = node('div', '', 'company-cards');
  const refresh = button('Actualiser la valorisation', refreshValues);
  const valuationNote = node('p', 'Le coût est converti au taux historique. La valeur actuelle utilise le taux récent. Le P&L couvre les positions qui disposent des deux montants en euros.', 'watch-empty');

  const importSection = node('details', '', 'watch-config');
  const file = input('file', { accept: '.json,application/json' });
  const previewArea = node('div');
  previewArea.setAttribute('aria-live', 'polite');
  const confirm = button('Importer les éléments prévisualisés', () => {
    if (!preview) return;
    try {
      if (preview.type === 'watch') {
        const merged = previewWatchImport(localStorage, preview.records);
        saveWatchImport(localStorage, merged);
        window.dispatchEvent(new Event(watchImportEvent));
        status.textContent = 'Suivi importé · ' + watchImportCounts(merged);
      } else {
        const merged = mergeFinanceSnapshot(loadPortfolio(localStorage), preview.records);
        persist(merged.state);
        status.textContent = 'Import enregistré · ' + importCounts(merged.added);
      }
      preview = null;
      file.value = '';
      previewArea.replaceChildren();
      confirm.hidden = true;
    } catch (error) { previewArea.textContent = error.message; }
  });
  confirm.hidden = true;
  importSection.append(node('summary', 'Importer un export Mon suivi ou Finance Dashboard'),
    field('Fichier JSON v1', file), previewArea, confirm);

  const favorites = node('details', '', 'watch-config');
  const alerts = node('details', '', 'watch-config');
  const journal = node('details', '', 'watch-config');
  const journalList = node('div');
  const journalTitle = node('summary', 'Journal d’exécution');
  const journalForm = node('form', '', 'portfolio-form');
  const journalFields = node('div', '', 'portfolio-fields');
  const tradeTicker = input('text', { required: true, maxLength: 20, placeholder: 'MC.PA' });
  const tradeSide = node('select', '', 'watch-search');
  tradeSide.append(new Option('Achat', 'buy'), new Option('Vente', 'sell'));
  const tradeQuantity = input('number', { required: true, min: 1e-12, step: 'any' });
  const tradePrice = input('number', { required: true, min: 1e-12, step: 'any' });
  const tradeDay = input('date', { required: true, max: localDay(), value: localDay() });
  const tradeVwap = input('number', { min: 1e-12, step: 'any' });
  const tradeNotes = input('text', { maxLength: 10000 });
  journalFields.append(field('Symbole Yahoo Finance', tradeTicker), field('Sens', tradeSide),
    field('Quantité', tradeQuantity), field('Prix d’exécution', tradePrice), field('Date d’exécution', tradeDay),
    field('VWAP (facultatif, même devise que le prix)', tradeVwap), field('Notes', tradeNotes));
  const journalActions = node('div', '', 'portfolio-actions');
  const journalStatus = node('p', '', 'watch-empty');
  journalStatus.setAttribute('role', 'status');
  const exportJournal = button('Télécharger le journal CSV', () => {
    const url = URL.createObjectURL(new Blob(['\uFEFF', journalCsv(state.trades)], { type: 'text/csv;charset=utf-8' }));
    Object.assign(node('a'), { href: url, download: 'vigie-marche-journal.csv' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  journalActions.append(Object.assign(node('button', 'Ajouter l’exécution', 'button'), { type: 'submit' }), exportJournal);
  journalForm.append(journalFields, journalActions);
  journal.append(journalTitle, journalForm, journalStatus, journalList);
  journalForm.addEventListener('submit', event => {
    event.preventDefault();
    try {
      persist(addJournalTrade(loadPortfolio(localStorage), {
        ticker: tradeTicker.value, side: tradeSide.value, quantity: tradeQuantity.valueAsNumber,
        exec_price: tradePrice.valueAsNumber, exec_date: tradeDay.value,
        vwap: tradeVwap.value === '' ? null : tradeVwap.valueAsNumber, notes: tradeNotes.value,
      }));
      journalForm.reset();
      tradeDay.value = localDay();
      journalStatus.textContent = 'Exécution ajoutée.';
    } catch (error) { journalStatus.textContent = error.message; }
  });
  mount.append(node('h2', 'Portefeuille'), note, form, status, refresh, totals, positions, valuationNote,
    importSection, favorites, alerts, journal);

  function invalidateValuation() {
    valuationRun++;
    values = null;
  }

  function persist(next) {
    savePortfolio(localStorage, next);
    state = next;
    invalidateValuation();
    render();
  }

  function resetForm() {
    form.reset();
    editingId = null;
    day.value = localDay();
    save.textContent = 'Ajouter la position';
    cancel.hidden = true;
  }

  function edit(row) {
    editingId = row.id;
    ticker.value = row.ticker;
    quantity.value = row.quantity;
    price.value = row.buy_price;
    currency.value = row.buy_currency ?? '';
    day.value = row.buy_date ?? '';
    notes.value = row.notes;
    save.textContent = 'Enregistrer la position';
    cancel.hidden = false;
    ticker.focus();
  }

  form.addEventListener('submit', event => {
    event.preventDefault();
    try {
      persist(replacePosition(loadPortfolio(localStorage), {
        ticker: ticker.value, quantity: quantity.valueAsNumber, buy_price: price.valueAsNumber,
        buy_currency: currency.value, buy_date: day.value, notes: notes.value,
      }, editingId));
      status.textContent = editingId ? 'Position modifiée.' : 'Position ajoutée.';
      resetForm();
    } catch (error) { status.textContent = error.message; }
  });

  async function refreshValues() {
    const run = ++valuationRun;
    const positions = valuationRequest(state);
    refresh.disabled = true;
    status.textContent = 'Valorisation en cours…';
    try {
      const response = await fetch('/api/portfolio/valuation', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ positions }),
        signal: AbortSignal.timeout(60000),
      });
      if (!response.ok) throw new Error('Service indisponible');
      const payload = await response.json();
      if (!Array.isArray(payload.positions) || !payload.totals) throw new Error('Réponse invalide');
      if (run !== valuationRun) return;
      values = payload;
      status.textContent = 'Valorisation actualisée.';
    } catch {
      if (run !== valuationRun) return;
      values = null;
      status.textContent = 'Valorisation indisponible. Réessayez lorsque le service de marché est accessible.';
    }
    render();
  }

  function importCounts(counts) {
    return [counts.positions + ' position(s)', counts.favorites + ' favori(s)',
      counts.price_alerts + ' alerte(s) de cours', counts.trades + ' exécution(s)'].join(' · ');
  }

  function watchImportCounts({ added, read }) {
    return added + ' nouveau(x) suivi(s) · ' + read + ' alerte(s) déjà lue(s) ajoutée(s) aux suivis existants.';
  }

  file.addEventListener('change', async () => {
    const run = ++importRun;
    const selected = file.files[0];
    preview = null;
    confirm.hidden = true;
    previewArea.replaceChildren();
    if (!selected) return;
    try {
      if (selected.size > 2_000_000) throw new Error('Le fichier dépasse 2 Mo.');
      const raw = await selected.text();
      if (run !== importRun) return;
      if (JSON.parse(raw)?.source === 'vigie-marche-mon-suivi') {
        const records = parseWatchSnapshot(JSON.parse(raw));
        const merged = previewWatchImport(localStorage, records);
        preview = { type: 'watch', records };
        previewArea.append(node('p', records.length + ' suivi(s) dans le fichier · ' + watchImportCounts(merged), 'watch-empty'),
          node('p', 'Si la société est déjà suivie, ses réglages locaux restent prioritaires.', 'watch-empty'));
        confirm.hidden = !merged.added && !merged.read;
        return;
      }
      const records = parseFinanceSnapshot(raw);
      const { added } = mergeFinanceSnapshot(loadPortfolio(localStorage), records);
      preview = { type: 'finance', records };
      const names = [records.positions, records.favorites, records.price_alerts, records.trades]
        .flatMap(rows => rows.slice(0, 3).map(row => row.ticker));
      previewArea.append(node('p', 'Éléments lus · ' + importCounts({
        positions: records.positions.length, favorites: records.favorites.length, price_alerts: records.price_alerts.length,
        trades: records.trades.length,
      }), 'watch-empty'));
      if (names.length) previewArea.append(node('p', 'Symboles dans l’aperçu · ' + [...new Set(names)].join(', '), 'watch-empty'));
      previewArea.append(node('p', 'Nouveaux éléments · ' + importCounts(added), 'watch-empty'));
      confirm.hidden = !Object.values(added).some(Boolean);
    } catch (error) {
      if (run === importRun) previewArea.textContent = 'Import impossible. ' + error.message;
    }
  });

  function renderFavorites() {
    const list = node('ul', '', 'watch-list');
    for (const row of state.favorites) {
      const item = node('li');
      item.append(document.createTextNode(row.name ? row.name + ' · ' + row.ticker : row.ticker));
      list.append(item);
    }
    favorites.replaceChildren(node('summary', 'Favoris de marché · ' + state.favorites.length),
      state.favorites.length ? list : node('p', 'Aucun favori importé.', 'watch-empty'));
  }

  function renderAlerts() {
    const list = node('ul', '', 'watch-list');
    for (const row of state.price_alerts) {
      const item = node('li');
      item.append(node('strong', row.ticker), node('p',
        (row.condition === 'above' ? 'Au-dessus de ' : 'En dessous de ') + number(row.price) +
        ' · ' + (row.active ? 'Active' : 'Désactivée'), 'watch-empty'));
      if (row.active && exactSymbol(row.ticker)) item.append(alertControl(row));
      list.append(item);
    }
    alerts.replaceChildren(node('summary', 'Alertes de cours · ' + state.price_alerts.length),
      state.price_alerts.length ? list : node('p', 'Aucune alerte de cours importée.', 'watch-empty'));
  }

  function renderJournal() {
    journalTitle.textContent = 'Journal d’exécution · ' + state.trades.length;
    exportJournal.disabled = !state.trades.length;
    const rows = [...state.trades].sort((a, b) => b.exec_date.localeCompare(a.exec_date)).map(trade => [
      trade.exec_date, trade.ticker, trade.side === 'buy' ? 'Achat' : 'Vente', number(trade.quantity),
      number(trade.exec_price), number(trade.vwap), number(trade.slippage_bps), trade.notes || '—',
    ]);
    journalList.replaceChildren(rows.length ? makeTable(
      ['Date', 'Symbole', 'Sens', 'Quantité', 'Prix', 'VWAP', 'Écart (pts de base)', 'Notes'], rows, 'Journal d’exécution',
    ) : node('p', 'Aucune exécution enregistrée.', 'watch-empty'));
  }

  function alertControl(row) {
    const area = node('div', '', 'portfolio-actions');
    const thresholdCurrency = input('text', { maxLength: 3, placeholder: 'EUR', value: row.currency ?? '' });
    const message = node('p', '', 'watch-empty');
    message.setAttribute('role', 'status');
    const control = button('Vérifier le seuil', async () => {
      const code = currencyCode(thresholdCurrency.value);
      if (!code) {
        message.textContent = 'Indiquez la devise du seuil importé.';
        thresholdCurrency.focus();
        return;
      }
      control.disabled = true;
      try {
        const current = loadPortfolio(localStorage);
        const next = { ...current, price_alerts: current.price_alerts.map(item => item.id === row.id ? { ...item, currency: code } : item) };
        savePortfolio(localStorage, next);
        state = next;
        const response = await fetch('/api/tools/price?symbol=' + encodeURIComponent(row.ticker), { signal: AbortSignal.timeout(15000) });
        if (!response.ok) throw new Error();
        const quote = await response.json();
        if (!Number.isFinite(quote.price) || currencyCode(quote.currency) !== code) {
          message.textContent = 'Le seuil et le cours doivent être dans la même devise de cotation.';
          return;
        }
        const triggered = row.condition === 'above' ? quote.price > row.price : quote.price < row.price;
        message.textContent = 'Cours ' + number(quote.price) + ' ' + code +
          (quote.as_of ? ' · ' + quote.as_of.slice(0, 10) : '') +
          (triggered ? ' · Seuil franchi.' : ' · Seuil non franchi.');
      } catch {
        message.textContent = 'Vérification du seuil indisponible.';
      } finally { control.disabled = false; }
    });
    area.append(field('Devise du seuil', thresholdCurrency), control, message);
    return area;
  }

  function render() {
    refresh.disabled = !state.positions.length;
    const valued = new Map((values?.positions ?? []).map(row => [row.id, row]));
    totals.replaceChildren();
    if (values) {
      for (const [label, key] of [['Investi', 'invested'], ['Valeur actuelle', 'current'], ['P&L', 'pnl']]) {
        const card = node('div', '', 'stat');
        card.append(node('small', label + ' · ' + values.totals[key + '_count'] + '/' + state.positions.length),
          node('strong', eur(values.totals[key])));
        totals.append(card);
      }
    }
    const rows = state.positions.map(row => {
      const valuation = valued.get(row.id);
      const actions = node('div', '', 'portfolio-actions');
      actions.append(button('Modifier', () => edit(row)), button('Supprimer', () => {
        if (!window.confirm('Supprimer cette position ' + row.ticker + ' ?')) return;
        try {
          persist(removePosition(loadPortfolio(localStorage), row.id));
          if (editingId === row.id) resetForm();
          status.textContent = 'Position supprimée.';
        } catch (error) { status.textContent = error.message; }
      }));
      const symbol = node('div', row.ticker);
      if (!exactSymbol(row.ticker)) symbol.append(node('p', 'Symbole à confirmer', 'watch-empty'));
      return [
        symbol, number(row.quantity), number(row.buy_price) + ' ' + (row.buy_currency ?? '· devise inconnue'),
        row.buy_date ?? '—', valuation?.price == null ? '—' :
          number(valuation.price) + ' ' + valuation.quote_currency + (valuation.as_of ? ' · ' + valuation.as_of.slice(0, 10) : ''),
        eur(valuation?.invested), eur(valuation?.current),
        eur(valuation?.pnl) + (Number.isFinite(valuation?.pnl_pct) ? ' (' + number(valuation.pnl_pct) + ' %)' : ''),
        row.notes || '—', actions,
      ];
    });
    const headers = ['Symbole', 'Quantité', 'Prix d’achat', 'Date d’achat', 'Dernier cours', 'Investi', 'Valeur actuelle', 'P&L', 'Notes', 'Actions'];
    positions.replaceChildren(rows.length ? makeTable(headers, rows) : node('p', 'Aucune position enregistrée.', 'watch-empty'));
    renderFavorites();
    renderAlerts();
    renderJournal();
  }

  window.addEventListener('storage', event => {
    if (event.key !== portfolioStorage) return;
    try {
      state = loadPortfolio(localStorage);
      invalidateValuation();
      render();
    } catch { status.textContent = 'Le portefeuille local est illisible.'; }
  });
  render();
}
