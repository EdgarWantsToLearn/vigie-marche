import { validIsin } from './isin.mjs';

const simplify = value => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const months = 'janvier fevrier mars avril mai juin juillet aout septembre octobre novembre decembre'.split(' ');
const currencies = { euro: 'EUR', euros: 'EUR', '€': 'EUR', 'dollar us': 'USD', 'dollars us': 'USD', 'livre sterling': 'GBP', 'franc suisse': 'CHF' };
const amountPattern = '[+-]?[\\d ]+(?:[.,]\\d+)?';
const aggregate = new RegExp('^PRIX\\s*:\\s*(' + amountPattern + ')\\s+([^\\n]+)\\nVOLUME\\s*:\\s*(' + amountPattern + ')\\s*$', 'mi');

function readDate(label) {
  const date = simplify(label).match(/^(\d{1,2})\s+([a-z]+)\s+(\d{4})$/);
  if (!date) return null;
  const [, day, month, year] = date;
  const index = months.indexOf(month);
  if (index < 0) return null;
  const iso = year + '-' + String(index + 1).padStart(2, '0') + '-' + day.padStart(2, '0');
  const parsed = new Date(iso);
  return Number.isFinite(parsed.valueOf()) && parsed.toISOString().startsWith(iso + 'T') ? iso : null;
}

function readCurrency(label) {
  const text = simplify(label.trim());
  return currencies[text] ?? (/^[A-Z]{3}$/.test(label.trim()) ? label.trim() : null);
}

function disclosedRole(owner) {
  if (/\b(?:liee?|liees?|conjoint|epou(?:x|se)|fils|fille)\b/.test(simplify(owner))) return 'Personne liée';
  const detail = simplify(owner.includes(',') ? owner.slice(owner.indexOf(',') + 1) : owner);
  const director = /\b(?:administrat(?:eur|rice)|membre du (?:conseil|directoire)|conseil d.administration|conseil de surveillance|supervisory board|board of directors)\b/.test(detail);
  const officer = /\b(?:president(?:e)?|direct(?:eur|rice)|gerant(?:e)?|direction|dirigeant(?:e)?|pdg|dg|ceo|cfo|coo|secretaire general(?:e)?|membre du comite executif)\b/.test(detail);
  return [officer && 'Dirigeant', director && 'Administrateur'].filter(Boolean).join(' · ');
}

function readOperation(nature, isShare, price, equityPlan) {
  const text = simplify(nature.trim());
  if (text.startsWith('don')) return 'G';
  if (text.startsWith('souscription')) return 'subscription';
  if (/^attribution|^acquisition gratuite/.test(text)) return 'A';
  if (/^exercice|^levee/.test(text)) return 'M';
  if (isShare && price > 0) {
    if (/^(?:achat|acquisition)(?: d.actions?)?$/.test(text) && equityPlan === false) return 'P';
    if (/^(?:vente|cession)(?: d.actions?)?$/.test(text)) return 'S';
  }
  return 'amf-other';
}

export function readAmfDisclosure(raw, record) {
  const text = raw.replace(/[\u00a0\u202f]/g, ' ').replace(/\r/g, '');
  const owner = text.match(/^PERSONNE [ÉE]TROITEMENT LI[ÉE]E\s*:\s*([\s\S]*?)\nNOTIFICATION\b/im)?.[1].trim().replace(/\s+/g, ' ');
  const firstFrenchPage = text.split(/^\s*NAME\s*\/\s*POSITION\b/im)[0];
  const headerIsin = firstFrenchPage.split('\n').slice(0, 10).join('\n')
    .match(/^([A-Z]{2}[A-Z0-9]{9}\d)\s*-\s*DD\d+\s*$/m)?.[1];
  const correction = /^NOTIFICATION INITIALE\s*\/\s*MODIFICATION\s*:\s*(?:modification|rectification|notification rectificative)\b/im.test(firstFrenchPage);
  const replaces = correction ? firstFrenchPage
    .match(/^(?:R[ÉE]F[ÉE]RENCE (?:DE LA )?(?:D[ÉE]CLARATION|NOTIFICATION) INITIALE|(?:ANNULE ET )?REMPLACE (?:LA (?:D[ÉE]CLARATION|NOTIFICATION) )?)\s*:?\s*(\d{4}DD\d+)\b/im)?.[1]?.toUpperCase() : undefined;
  const sections = firstFrenchPage.split(/^\s*DATE DE LA TRANSACTION\s*:\s*/im).slice(1);
  const role = owner ? disclosedRole(owner) : '';
  return sections.flatMap((section, index) => {
    const executionDate = readDate(section.split('\n')[0].trim());
    const nature = section.match(/^NATURE DE LA TRANSACTION\s*:\s*([^\n]+)/im)?.[1].trim();
    const security = section.match(/^DESCRIPTION DE L[’']INSTRUMENT FINANCIER\s*:\s*([^\n]+)/im)?.[1].trim();
    if (!executionDate || !nature || !security) return [];
    const priceAndVolume = section.match(aggregate);
    const price = priceAndVolume ? Number(priceAndVolume[1].replaceAll(' ', '').replace(',', '.')) : null;
    const shares = priceAndVolume ? Number(priceAndVolume[3].replaceAll(' ', '').replace(',', '.')) : null;
    const currency = priceAndVolume ? readCurrency(priceAndVolume[2]) : null;
    const plan = section.match(/^D[’']ACTIONS GRATUITES OU DE PERFORMANCES\s*:\s*(OUI|NON)\b/im)?.[1].toUpperCase();
    const equityPlan = plan === 'OUI' ? true : plan === 'NON' ? false : null;
    const isShare = /^actions?\b/i.test(security);
    const explicitIsin = section.match(/^(?:ISIN|CODE (?:ISIN|D[’']IDENTIFICATION(?: DE L[’']INSTRUMENT FINANCIER)?))\s*:\s*([A-Z]{2}[A-Z0-9]{9}\d)\b/im)?.[1]?.toUpperCase()
      ?? security.match(/\b([A-Z]{2}[A-Z0-9]{9}\d)\b/)?.[1];
    const identifier = explicitIsin ?? (/^actions?(?: ordinaires?)?$/.test(simplify(security)) ? headerIsin : null);
    const code = readOperation(nature, isShare, price, equityPlan);
    return [{
      ...record, id: record.id + ':' + index, owner: owner ?? '', role,
      leadership: role.includes('Dirigeant') || role.includes('Administrateur'),
      date: executionDate, code, nature, security, isShare, equityPlan, correction, replaces,
      isin: isShare && validIsin(identifier) ? identifier : null,
      price: Number.isFinite(price) ? price : null,
      shares: Number.isFinite(shares) ? shares : null, currency,
    }];
  });
}
