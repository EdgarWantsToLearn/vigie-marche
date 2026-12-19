import { filterCompanyRows } from './company-filter.mjs';

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

export function companyBrief(rows, kind, days, issuer) {
  const visible = filterCompanyRows(rows, kind);
  const buys = visible.filter(row => row.code === 'P');
  const sales = visible.filter(row => row.code === 'S');
  const plans = visible.filter(row => row.planned || row.equityPlan);
  const owners = new Set(visible.map(row => row.owner?.trim().toLowerCase()).filter(Boolean));
  const deposits = new Set(visible.map(row => row.accession).filter(Boolean));
  const scope = `Pour ${issuer}, sur les ${days} derniers jours de publication, ${count(visible.length, 'opération déclarée', 'opérations déclarées')} correspond${visible.length === 1 ? '' : 'ent'} au filtre choisi.`;
  if (!visible.length) return {
    summary: scope,
    context: rows.length ? 'D’autres types d’opérations sont présents sur cette période.' : 'Aucun dépôt de cette société n’est chargé sur cette période.',
    reading: 'Aucun signal ne peut être tiré de ce filtre.',
  };
  const context = `${count(buys.length, 'achat', 'achats')}, ${count(sales.length, 'vente', 'ventes')} · ${count(deposits.size, 'dépôt', 'dépôts')} · ${count(owners.size, 'déclarant identifié', 'déclarants identifiés')}.${plans.length ? ` ${count(plans.length, 'opération est signalée', 'opérations sont signalées')} sous plan.` : ''}`;
  const reading = buys.length && sales.length
    ? 'Achats et ventes coexistent dans les déclarations visibles ; leur motivation n’est pas connue.'
    : sales.length && plans.length === sales.length && visible.length === sales.length
      ? 'Toutes les ventes visibles sont signalées sous plan. Leur nombre ne suffit pas à conclure à une nouvelle décision de vente.'
      : buys.length && owners.size > 1
        ? 'Plusieurs déclarants ont acheté sur cette période ; leurs motivations ne sont pas connues.'
        : 'Ces déclarations seules ne permettent pas de conclure à une intention commune.';
  return { summary: scope, context, reading };
}
