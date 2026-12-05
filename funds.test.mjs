import assert from 'node:assert/strict';
import test from 'node:test';

const filings = [
  ['13F-HR/A', '2027-03-31', '2027-05-20', '0001067983-27-000004'],
  ['13F-NT', '2027-03-31', '2027-05-18', '0001067983-27-000005'],
  ['13F-HR', '2027-03-31', '2027-05-15', '0001067983-27-000003'],
  ['13F-HR/A', '2026-12-31', '2027-05-15', '0001067983-27-000002'],
  ['13F-HR', '2026-12-31', '2027-02-14', '0001067983-27-000001'],
];

const recent = {
  form: filings.map(row => row[0]),
  reportDate: filings.map(row => row[1]),
  filingDate: filings.map(row => row[2]),
  accessionNumber: filings.map(row => row[3]),
  acceptanceDateTime: filings.map(row => row[2] + 'T20:01:00.000Z'),
};

function document(entry, positions, amendment = '', declaredCount = positions.length) {
  const rows = positions.map(([cusip, quantity, value, option = '']) => `
    <f:infoTable>
      <f:nameOfIssuer>ALPHA &amp; CO</f:nameOfIssuer><f:titleOfClass>COM</f:titleOfClass>
      <f:cusip>${cusip}</f:cusip><f:value>${value}</f:value>
      <f:shrsOrPrnAmt><f:sshPrnamt>${quantity}</f:sshPrnamt><f:sshPrnamtType>SH</f:sshPrnamtType></f:shrsOrPrnAmt>
      ${option && '<f:putCall>' + option + '</f:putCall>'}
    </f:infoTable>`).join('');
  const period = entry[1].slice(5) + '-' + entry[1].slice(0, 4);
  return `<SEC-DOCUMENT><DOCUMENT><XML><edgarSubmission>
    <submissionType>${entry[0]}</submissionType><reportCalendarOrQuarter>${period}</reportCalendarOrQuarter>
    ${amendment && '<amendmentType>' + amendment + '</amendmentType>'}
    <tableEntryTotal>${declaredCount}</tableEntryTotal></edgarSubmission></XML></DOCUMENT>
    <DOCUMENT><XML><f:informationTable xmlns:f="urn:sec:13f">${rows}
    </f:informationTable></XML></DOCUMENT></SEC-DOCUMENT>`;
}

function fetcherFor({ malformedPrior = false } = {}) {
  const inputs = [
    document(filings[0], [['000000001', 30, 600], ['000000001', 12, 240], ['000000001', 100, 2000, 'Call'], ['000000003', 20, 200]], 'RESTATEMENT'),
    '',
    document(filings[2], [['000000001', 100, 2000]]),
    document(filings[3], [['000000002', 5, 40]], 'NEW HOLDINGS'),
    document(filings[4], [['000000001', 25, 300]], '', malformedPrior ? 2 : 1),
  ];
  return async address => {
    if (address.endsWith('/CIK0001067983.json')) return Response.json({ filings: { recent } });
    const index = filings.findIndex(row => address.endsWith('/' + row[3] + '.txt'));
    return index >= 0 ? new Response(inputs[index]) : new Response('', { status: 503 });
  };
}

test('compares consecutive 13F quarters with restatements, added holdings and duplicate shares', async () => {
  const { getFunds } = await import('./funds.mjs');
  const result = await getFunds(fetcherFor());
  const manager = result.managers.find(row => row.cik === '0001067983');
  assert.equal(result.status, 'partial');
  assert.equal(manager.status, 'live');
  assert.equal(manager.current.reportDate, '2027-03-31');
  assert.equal(manager.current.filings[1].filedOn, '2027-05-20');
  assert.equal(manager.previous.reportDate, '2026-12-31');
  assert.equal(manager.positions.length, 2);
  assert.equal(manager.positions[0].issuer, 'ALPHA & CO');
  assert.equal(manager.positions[0].quantity, 42);
  assert.equal(manager.positions[0].value, 840);
  assert.deepEqual(manager.changes.map(row => [row.cusip, row.change, row.difference]), [
    ['000000001', 'increased', 17], ['000000003', 'appeared', null], ['000000002', 'disappeared', null],
  ]);
});

test('keeps current 13F positions visible when the previous table is incomplete', async () => {
  const { getFunds } = await import('./funds.mjs');
  const result = await getFunds(fetcherFor({ malformedPrior: true }));
  const manager = result.managers[0];
  assert.equal(manager.status, 'partial');
  assert.equal(manager.previous, null);
  assert.equal(manager.changes, null);
  assert.equal(manager.positions[0].value, 840);
});

test('surfaces the dated 13F reference during a complete upstream failure', async () => {
  const { getFunds } = await import('./funds.mjs');
  const result = await getFunds(async () => new Response('', { status: 429 }));
  assert.equal(result.status, 'stale');
  assert.equal(result.managers.length, 3);
  for (const manager of result.managers) {
    assert.equal(manager.status, 'stale');
    assert.equal(manager.current.reportDate, '2026-09-30');
    assert.equal(manager.current.filings[0].filedOn, '2026-11-16');
    assert.match(manager.current.filings[0].url, /^https:\/\/www\.sec\.gov\/Archives\//);
    assert.ok(manager.positions.length);
  }
});
