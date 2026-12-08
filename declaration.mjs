export function declaredPlans(row) {
  return [
    row.planned === true && 'Plan 10b5-1 signalé dans le dépôt',
    row.equityPlan === true && 'Plan d’actions signalé dans le dépôt',
  ].filter(Boolean);
}

export function declarationPath(market, id, origin) {
  const path = '#declaration/' + market + '/' + encodeURIComponent(id);
  return origin === 'email' || origin === 'site' ? path + '?origine=alerte-' + origin : path;
}

export function declarationUrl(base, market, id, origin) {
  const url = new URL(declarationPath(market, id, origin), base);
  url.search = '';
  return url.href;
}

export function declarationShareUrl(base, market, id) {
  return new URL('/declaration/' + market + '/' + encodeURIComponent(id), base).href;
}

export function declarationFromSharePath(pathname) {
  return pathname.startsWith('/declaration/') ? declarationFromHash('#' + pathname.slice(1)) : null;
}

const references = {
  FR: /^(\d{4}DD\d{1,15})(?::\d{1,8})?$/,
  US: /^(\d{10}-\d{2}-\d{6}):\d{1,8}$/,
};

export function declarationReference(market, id) {
  const match = Object.hasOwn(references, market) && references[market].exec(id);
  return match ? { market, accession: match[1], id } : null;
}

export function declarationFromHash(hash) {
  const match = /^#declaration\/(FR|US)\/([^/?]{1,60})(?:\?origine=alerte-(email|site))?$/.exec(hash);
  if (!match) return null;
  try {
    const reference = declarationReference(match[1], decodeURIComponent(match[2]));
    return reference && match[3] ? { ...reference, origin: match[3] } : reference;
  } catch {
    return null;
  }
}
