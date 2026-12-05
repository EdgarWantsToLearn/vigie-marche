function filing(cik, accession, published, ticker, issuer, owner, role, major, trades) {
  const source = 'https://www.sec.gov/Archives/edgar/data/' + cik + '/' + accession.replaceAll('-', '') + '/' + accession + '-index.htm';
  return trades.map(([date, code, shares, price], index) => ({
    accession, id: accession + ':' + index, source, published, ticker, issuer, owner, role, major, date, code, shares, price, form: '4', security: 'Actions ordinaires',
    leadership: /Dirigeant|Administrateur/.test(role), isShare: true, currency: 'USD',
  }));
}

export default [
  ...filing(1065088, '0001065088-26-000237', '2026-11-25T12:00:49-05:00', 'EBAY', 'eBay Inc.', 'Jamie Iannone', 'Dirigeant · Administrateur', false, [
    ['2026-11-23', 'S', 10910, 118.02],
  ]),
  ...filing(1781162, '0000905148-26-005172', '2026-11-24T19:48:18-05:00', 'MNTS', 'Momentus Inc.', 'Ronald W. Burkle / OA3, LLC', 'Groupe détenant 10 %', true, [
    ['2026-11-20', 'P', 616444, 1.95],
  ]),
  ...filing(1624919, '0001753926-26-002241', '2026-11-24T07:04:30-05:00', 'VANI', 'Vivani Medical', 'Gregg Williams', 'Grand actionnaire · Administrateur', true, [
    ['2026-11-23', 'P', 4950496, 1.01],
    ['2026-11-23', 'P', 30447, 1.187],
    ['2026-11-20', 'P', 227959, 1.137],
  ]),
  ...filing(1879565, '0001879565-26-000006', '2026-11-18T16:04:50-05:00', 'FWRG', 'First Watch Restaurant Group', 'Christopher Anthony Tomasso', 'Dirigeant · Administrateur', false, [
    ['2026-11-18', 'S', 47429, 13.16],
    ['2026-11-18', 'M', 47429, 8.45],
    ['2026-11-17', 'S', 2571, 13.26],
    ['2026-11-16', 'S', 50000, 13.25],
  ]),
  ...filing(1604405, '0001213900-26-105429', '2026-09-30T21:50:02-04:00', 'GYGY', 'Game Your Game', 'Grafiti Group LLC / Nadir Ali', 'Grand actionnaire', true, [
    ['2026-09-28', 'S', 4012678, 1.15],
  ]),
];
