import { declarationFromSharePath, declarationShareUrl } from './declaration.mjs';
import { readDeclaration } from './history-store.mjs';

const publicationDates = {
  FR: new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: 'Europe/Paris' }),
  US: new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: 'America/New_York' }),
};
const entities = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = text => String(text).replace(/[&<>"']/g, symbol => entities[symbol]);

export async function declarationPreview(request, db, page, imagePath) {
  const url = new URL(request.url);
  const reference = declarationFromSharePath(url.pathname);
  const rows = reference ? await readDeclaration(db, reference) : [];
  if (!rows.length) return new Response('Déclaration introuvable', { status: 404 });

  const row = rows[0];
  const regulator = reference.market === 'FR' ? 'AMF' : 'SEC';
  const action = reference.id !== reference.accession && row.code === 'P' ? 'Achat'
    : reference.id !== reference.accession && row.code === 'S' ? 'Vente' : 'Déclaration ' + regulator;
  const date = Date.parse(row.published);
  const published = Number.isFinite(date) ? publicationDates[reference.market].format(date) : '';
  const issuer = row.issuer || 'Société non renseignée';
  const title = [issuer, action, published].filter(Boolean).join(' · ');
  const description = published
    ? 'Publié le ' + published + ' par ' + (regulator === 'AMF' ? 'l’AMF' : 'la SEC') + '. Voir la fiche et le dépôt officiel.'
    : 'Voir la fiche et le dépôt officiel ' + regulator + '.';
  const canonical = declarationShareUrl(url.origin, reference.market, reference.id);
  const tags = Object.entries({
    'og:title': title,
    'og:description': description,
    'og:type': 'article',
    'og:site_name': 'Vigie Marché by Everseel',
    'og:locale': 'fr_FR',
    'og:url': canonical,
    'og:image': new URL(imagePath, url.origin).href,
    'og:image:alt': 'Vigie Marché · Déclarations de dirigeants',
    'og:image:width': '1200',
    'og:image:height': '630',
  }).map(([property, value]) => `<meta property="${property}" content="${escapeHtml(value)}">`).join('\n');
  const html = page
    .replace(/<title>[^<]*<\/title>/, () => '<title>' + escapeHtml(title) + ' · Vigie Marché by Everseel</title>')
    .replace(/<meta name="description" content="[^"]*">/, () => '<meta name="description" content="' + escapeHtml(description) + '">')
    .replace('<!-- DECLARATION_PREVIEW -->', () => tags + '\n<link rel="canonical" href="' + escapeHtml(canonical) + '">');

  return new Response(request.method === 'HEAD' ? null : html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'private, no-cache',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
