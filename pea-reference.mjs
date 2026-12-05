const marketPage = 'https://live.euronext.com/fr/product/';
export const sp500Pea = 'FR0011871128';
export const amundiPea = 'https://www.amundietf.fr/fr/particuliers/produits-etf/recherche?pea=true';
export const peaMarketPage = (isin, mic) => marketPage + (isin === sp500Pea ? 'etfs/' : 'equities/') +
  isin + '-' + mic + '/market-information';

const referenceDate = '2026-12-05';
const references = {
  FR0000052292: 'XPAR',
  FR0000063935: 'XPAR',
  FR0000065484: 'XPAR',
  FR0000074783: 'XPAR',
  FR0000130809: 'XPAR',
  FR0004045847: 'ALXP',
  FR0004174233: 'ALXP',
  FR0010654087: 'ALXP',
  FR0011341205: 'XPAR',
  FR0011871128: 'XPAR',
  FR0014003TT8: 'XPAR',
  FR0014005HJ9: 'XPAR',
};

export const knownVenue = isin => Object.hasOwn(references, isin) ? references[isin] : null;

export function recentPeaReference(isin, now = Date.now()) {
  const mic = knownVenue(isin);
  if (!mic || now >= Date.parse(referenceDate) + 7 * 86_400_000) return null;
  return {
    status: 'eligible', source: peaMarketPage(isin, mic), checkedOn: referenceDate,
    reference: true,
  };
}
