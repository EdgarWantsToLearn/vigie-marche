import { amount } from './analysis.mjs';
import { resolveInstrument } from './instrument-identity.mjs';

const day = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : null;
const plural = (count, singular, multiple) => `${count} ${count === 1 ? singular : multiple}`;
const number = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 4 });
const date = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const formattedDay = value => value ? date.format(new Date(value + 'T12:00:00Z')) : null;
const daysBetween = (start, end) => Math.round((Date.parse(end + 'T12:00:00Z') - Date.parse(start + 'T12:00:00Z')) / 86_400_000);
const publicationDay = row => {
  if (row.approximateTime) return day(row.published);
  const timestamp = Date.parse(row.published);
  if (!Number.isFinite(timestamp)) return day(row.published);
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: row.market === 'FR' ? 'Europe/Paris' : 'America/New_York',
    year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(timestamp);
};

function selectedOperation(row) {
  const side = row.code === 'P' ? 'Achat' : row.code === 'S' ? 'Vente' : 'Opération';
  const quantity = Number.isFinite(row.shares) ? ` de ${number.format(row.shares)} ${row.isShare ? 'actions' : 'titres'}` : '';
  const owner = row.owner ? ` par ${row.owner}` : '';
  const execution = formattedDay(day(row.date));
  const value = amount(row);
  let text = `${side}${quantity}${owner}${execution ? ` le ${execution}` : ''}.`;
  if (value !== null) {
    try {
      text += ` Montant estimé : ${new Intl.NumberFormat('fr-FR', { style: 'currency', currency: row.currency, maximumFractionDigits: 2 }).format(value)}.`;
    } catch { /* Une devise inconnue ne donne pas de montant formaté. */ }
  }
  return text;
}

export function declarationBrief(row, availableRows = []) {
  const filing = [...new Map(availableRows.filter(item => item.accession === row.accession).map(item => [item.id, item])).values()];
  if (!filing.some(item => item.id === row.id)) filing.push(row);
  const buys = filing.filter(item => item.code === 'P').length;
  const sells = filing.filter(item => item.code === 'S').length;
  const action = buys && sells ? `${plural(buys, 'achat', 'achats')} et ${plural(sells, 'vente', 'ventes')}`
    : buys ? plural(buys, 'achat', 'achats') : sells ? plural(sells, 'vente', 'ventes') : 'une autre opération';
  const executionDay = day(row.date);
  const publishedDay = publicationDay(row);
  const delay = executionDay && publishedDay ? daysBetween(executionDay, publishedDay) : null;
  const timing = delay === null ? 'Date d’exécution ou de publication non renseignée.'
    : delay < 0 ? 'Publication antérieure à l’exécution déclarée : dates à vérifier.'
      : delay === 0 ? 'Dépôt publié le jour de l’opération.'
        : `Dépôt publié ${plural(delay, 'jour', 'jours')} après l’opération.`;
  const filingText = filing.length > 1 ? ` Le même dépôt contient ${action} au total.` : '';
  const summary = selectedOperation(row) + ' ' + timing + filingText;

  const referenceDay = executionDay ?? publishedDay;
  const referenceTime = referenceDay ? Date.parse(referenceDay + 'T12:00:00Z') : NaN;
  const identity = item => row.market === 'FR'
    ? Boolean(row.isin && item.isin === row.isin)
    : Boolean(row.issuerCik && item.issuerCik === row.issuerCik && row.ticker && item.ticker === row.ticker);
  const related = [...new Map(availableRows.filter(item => {
    if (item.accession === row.accession || !['P', 'S'].includes(item.code) || !identity(item)) return false;
    const operationDay = day(item.date) ?? day(item.published);
    const gap = operationDay ? Math.abs(Date.parse(operationDay + 'T12:00:00Z') - referenceTime) : Infinity;
    return gap <= 30 * 86_400_000;
  }).map(item => [item.id, item])).values()];
  const otherBuys = related.filter(item => item.code === 'P').length;
  const otherSales = related.filter(item => item.code === 'S').length;
  const filings = new Set(related.map(item => item.accession)).size;
  const sameOwner = related.filter(item => row.owner && item.owner?.trim().toLowerCase() === row.owner.trim().toLowerCase()).length;
  const otherOwners = new Set(related.map(item => item.owner?.trim().toLowerCase()).filter(owner => owner && owner !== row.owner?.trim().toLowerCase())).size;
  const otherPlans = related.filter(item => item.planned || item.equityPlan).length;
  const selectedPublished = Date.parse(row.published);
  const knownAtPublication = related.filter(item => Number.isFinite(selectedPublished) && Number.isFinite(Date.parse(item.published)) && Date.parse(item.published) <= selectedPublished).length;
  const laterPublications = related.filter(item => Number.isFinite(selectedPublished) && Number.isFinite(Date.parse(item.published)) && Date.parse(item.published) > selectedPublished).length;
  const timingContext = Number.isFinite(selectedPublished)
    ? `${knownAtPublication === 0 ? 'Aucune autre opération n’était déjà publiée' : `${knownAtPublication} ${knownAtPublication === 1 ? 'opération était déjà publiée' : 'opérations étaient déjà publiées'}`} lors de ce dépôt ; ${laterPublications === 0 ? 'aucune publiée ensuite' : laterPublications === 1 ? '1 a été publiée ensuite' : `${laterPublications} ont été publiées ensuite`}. ` : '';
  const context = related.length
    ? `Sur ce titre, dans les 30 jours autour de l’exécution : ${plural(otherBuys, 'autre achat', 'autres achats')} et ${plural(otherSales, 'autre vente', 'autres ventes')} dans ${plural(filings, 'autre dépôt', 'autres dépôts')}. ${timingContext}Même déclarant : ${plural(sameOwner, 'autre opération', 'autres opérations')} ; ${plural(otherOwners, 'autre déclarant', 'autres déclarants')}.${otherPlans ? ` ${plural(otherPlans, 'opération proche est déclarée', 'opérations proches sont déclarées')} sous plan.` : ''}`
    : 'Aucune autre opération sur ce titre dans les déclarations chargées à 30 jours de l’exécution.';
  const allPlannedSales = buys + otherBuys === 0 && related.length > 0 &&
    [...filing, ...related].every(item => item.code === 'S' && (item.planned || item.equityPlan));
  const reading = allPlannedSales
    ? 'Ces ventes rapprochées sont toutes signalées sous plan. Leur nombre ne suffit pas à conclure à une nouvelle décision de vente.'
    : otherBuys && (sells || otherSales)
      ? 'Achats et ventes coexistent dans cette fenêtre. Les dépôts ne permettent pas d’en déduire une intention commune.'
      : otherBuys && otherOwners
        ? 'Plusieurs déclarants ont acheté dans cette fenêtre, d’après les dépôts chargés. Leur motivation n’est pas connue.'
        : related.length
          ? 'Ces opérations sont rapprochées dans le temps, mais les dépôts ne renseignent pas la motivation des déclarants.'
          : 'Aucune répétition n’est visible dans les déclarations chargées ; la couverture reste partielle.';

  const limits = [row.market === 'FR' ? 'Source AMF' : 'Source SEC'];
  const identityStatus = resolveInstrument(row).status === 'verified' ? 'usable' : 'missing';
  if (identityStatus === 'missing') limits.push('cotation hors du référentiel vérifié de Vigie Marché');
  else limits.push('cotation du titre à contrôler sur la fiche société');
  if (!executionDay) limits.push('date d’exécution non renseignée');
  if (amount(row) === null && ['P', 'S'].includes(row.code)) limits.push('montant non calculable');
  if (row.correction || row.form === '4/A') limits.push('dépôt rectificatif');
  if (row.planned) limits.push('plan 10b5-1 signalé');
  if (row.equityPlan) limits.push('plan d’actions signalé');
  limits.push('couverture partielle des déclarations chargées');
  return { summary, context, reading, quality: limits.join(' · ') + '.', identityStatus };
}
