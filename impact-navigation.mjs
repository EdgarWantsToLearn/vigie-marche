export function impactReturnTarget(impactReturn, declarationHash, savedView, previousView) {
  if (impactReturn?.declarationHash === declarationHash) return {
    href: impactReturn.companyHash,
    label: 'Retour aux rendements',
  };
  const view = ['accueil', 'suivi', 'transactions'].includes(savedView) ? savedView : previousView;
  return {
    href: '#' + view,
    label: { accueil: 'Retour à l’accueil', suivi: 'Retour à mon suivi', transactions: 'Retour aux déclarations' }[view],
  };
}
