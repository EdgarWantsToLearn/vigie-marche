import { blocks, decode, field } from './edgar.mjs';

const managers = [
  { cik: '0001067983', name: 'Berkshire Hathaway Inc.' },
  { cik: '0001350694', name: 'Bridgewater Associates, LP' },
  { cik: '0002026053', name: 'Pershing Square Inc.' },
];
const sec = 'https://www.sec.gov';
const secData = 'https://data.sec.gov';
const headers = { 'User-Agent': 'Vigie Marche EDGAR research contact support@openai.com', Accept: '*/*' };
const maxPositions = 5;
const referenceCheckedOn = '2026-12-05';

// Excerpts computed from the SEC's public tables, including the Pershing Square Q2 amendment.
const reference = {
  '0001067983': {
    referenceCheckedOn,
    current: { reportDate: '2026-09-30', filings: [{ filedOn: '2026-11-16', url: filingUrls('0001067983', '0001193125-26-463399', 'html').url, amendment: '' }] },
    previous: { reportDate: '2026-06-30', filings: [{ filedOn: '2026-08-14', url: filingUrls('0001067983', '0001193125-26-352200', 'htm').url, amendment: '' }] },
    positions: [
      {cusip: "037833100", issuer: "APPLE INC", security: "COM", quantity: 227917808, value: 75901188420},
      {cusip: "025816109", issuer: "AMERICAN EXPRESS CO", security: "COM", quantity: 151610700, value: 46104813870},
      {cusip: "191216100", issuer: "COCA COLA CO", security: "COM", quantity: 400000000, value: 34432000000},
      {cusip: "02079K305", issuer: "ALPHABET INC", security: "CAP STK CL A", quantity: 78791167, value: 27110464741},
      {cusip: "060505104", issuer: "BANK OF AMER CORP", security: "COM", quantity: 455860908, value: 24812509222},
    ],
    changes: [
      {cusip: "060505104", issuer: "BANK OF AMER CORP", security: "COM", quantity: 455860908, value: 24812509222, change: "decreased", difference: -27533107},
      {cusip: "23918K108", issuer: "DAVITA INC", security: "COM", quantity: 28697229, value: 5019719296, change: "decreased", difference: -182980},
      {cusip: "247361702", issuer: "DELTA AIR LINES INC", security: "COM NEW", quantity: 64450000, value: 5378997000, change: "increased", difference: 7130000},
      {cusip: "92343E102", issuer: "VERISIGN INC", security: "COM", quantity: 5922136, value: 1670101573, change: "decreased", difference: -3067744},
      {cusip: "501044101", issuer: "KROGER CO", security: "COM", quantity: 35000000, value: 2051700000, change: "decreased", difference: -4000000},
    ],
  },
  '0001350694': {
    referenceCheckedOn,
    current: { reportDate: '2026-09-30', filings: [{ filedOn: '2026-11-16', url: filingUrls('0001350694', '0001350694-26-000004', 'htm').url, amendment: '' }] },
    previous: { reportDate: '2026-06-30', filings: [{ filedOn: '2026-08-14', url: filingUrls('0001350694', '0001350694-26-000003', 'html').url, amendment: '' }] },
    positions: [
      {cusip: "78462F103", issuer: "STATE STR SPDR S&P 500 ETF T", security: "TR UNIT", quantity: 3403317, value: 2595471644},
      {cusip: "464287200", issuer: "ISHARES TR", security: "CORE S&P500 ETF", quantity: 1508053, value: 1154942390},
      {cusip: "67066G104", issuer: "NVIDIA CORPORATION", security: "COM", quantity: 2688221, value: 613935912},
      {cusip: "11135F101", issuer: "BROADCOM INC", security: "COM", quantity: 1314746, value: 461725648},
      {cusip: "512807306", issuer: "LAM RESEARCH CORP", security: "COM NEW", quantity: 1059885, value: 348182821},
    ],
    changes: [
      {cusip: "78462F103", issuer: "STATE STR SPDR S&P 500 ETF T", security: "TR UNIT", quantity: 3403317, value: 2595471644, change: "decreased", difference: -1916991},
      {cusip: "464287200", issuer: "ISHARES TR", security: "CORE S&P500 ETF", quantity: 1508053, value: 1154942390, change: "decreased", difference: -1494233},
      {cusip: "67066G104", issuer: "NVIDIA CORPORATION", security: "COM", quantity: 2688221, value: 613935912, change: "decreased", difference: -1177974},
      {cusip: "11135F101", issuer: "BROADCOM INC", security: "COM", quantity: 1314746, value: 461725648, change: "decreased", difference: -3177},
      {cusip: "023135106", issuer: "AMAZON COM INC", security: "COM", quantity: 970756, value: 241863857, change: "decreased", difference: -1054725},
    ],
  },
  '0002026053': {
    referenceCheckedOn,
    current: { reportDate: '2026-09-30', filings: [{ filedOn: '2026-11-16', url: filingUrls('0002026053', '0001172661-26-005427', 'htm').url, amendment: '' }] },
    previous: { reportDate: '2026-06-30', filings: [{ filedOn: '2026-08-14', url: filingUrls('0002026053', '0001172661-26-003790', 'htm').url, amendment: '' }, { filedOn: '2026-11-16', url: filingUrls('0002026053', '0001172661-26-005426', 'htm').url, amendment: 'NEW HOLDINGS' }] },
    positions: [
      {cusip: "71531U102", issuer: "PERSHING SQUARE INC", security: "COM", quantity: 184289699, value: 10309165762},
      {cusip: "90353T100", issuer: "UBER TECHNOLOGIES INC", security: "COM", quantity: 34268279, value: 2347719794},
      {cusip: "023135106", issuer: "AMAZON COM INC", security: "COM", quantity: 8505779, value: 2119214838},
      {cusip: "594918104", issuer: "MICROSOFT CORP", security: "COM", quantity: 4064779, value: 2084825149},
      {cusip: "30303M102", issuer: "META PLATFORMS INC", security: "CL A", quantity: 2833299, value: 2054651769},
    ],
    changes: [
      {cusip: "90353T100", issuer: "UBER TECHNOLOGIES INC", security: "COM", quantity: 34268279, value: 2347719794, change: "decreased", difference: -57921},
      {cusip: "11271J107", issuer: "BROOKFIELD CORP", security: "CL A LTD VT SH", quantity: 51331099, value: 1871531870, change: "decreased", difference: -6149948},
      {cusip: "594918104", issuer: "MICROSOFT CORP", security: "COM", quantity: 4064779, value: 2084825149, change: "decreased", difference: -2141951},
      {cusip: "023135106", issuer: "AMAZON COM INC", security: "COM", quantity: 8505779, value: 2119214838, change: "decreased", difference: -58078},
      {cusip: "30303M102", issuer: "META PLATFORMS INC", security: "CL A", quantity: 2833299, value: 2054651769, change: "decreased", difference: -362763},
    ],
  },
};

function filingUrls(cik, accession, extension = 'htm') {
  const directory = sec + '/Archives/edgar/data/' + Number(cik) + '/' + accession.replaceAll('-', '') + '/';
  return { url: directory + accession + '-index.' + extension, textUrl: directory + accession + '.txt' };
}

function reportDate(value) {
  return /^\d{4}-(?:03-31|06-30|09-30|12-31)$/.test(value);
}

function filingsFromIndex({ filings } = {}, cik) {
  const recent = filings?.recent;
  if (!Array.isArray(recent?.form) || !Array.isArray(recent.reportDate) ||
      !Array.isArray(recent.filingDate) || !Array.isArray(recent.accessionNumber)) {
    throw new Error('Index 13F incomplet.');
  }
  const reports = new Map();
  for (const [index, form] of recent.form.entries()) {
    if (form !== '13F-HR' && form !== '13F-HR/A') continue;
    const period = recent.reportDate[index];
    const filedOn = recent.filingDate[index];
    const accession = recent.accessionNumber[index];
    if (!reportDate(period) || !/^\d{4}-\d{2}-\d{2}$/.test(filedOn) || !/^\d{10}-\d{2}-\d{6}$/.test(accession)) {
      throw new Error('Métadonnées 13F non reconnues.');
    }
    if (!reports.has(period)) reports.set(period, []);
    const urls = filingUrls(cik, accession);
    reports.get(period).push({ form, filedOn, accession, period, ...urls, accepted: recent.acceptanceDateTime?.[index] ?? '' });
  }
  return [...reports].sort(([a], [b]) => b.localeCompare(a));
}

function nonnegativeInteger(value) {
  const number = Number(value.trim());
  if (!/^\d+$/.test(value.trim()) || !Number.isSafeInteger(number)) {
    throw new Error('Quantité ou valeur 13F non reconnue.');
  }
  return number;
}

function readSubmission(text, entry) {
  // The XML tables may use a default namespace or qualified element names.
  const xml = text.replace(/(<\/?)[\w.-]+:(?=[\w.-]+)/g, '$1');
  const cover = field(xml, 'edgarSubmission');
  const table = field(xml, 'informationTable');
  const end = field(cover, 'reportCalendarOrQuarter').trim().match(/^(\d{2})-(\d{2})-(\d{4})$/);
  if (!cover || !end || [end[3], end[1], end[2]].join('-') !== entry.period ||
      field(cover, 'submissionType').trim() !== entry.form) {
    throw new Error('Dépôt 13F non reconnu.');
  }
  const amendment = field(cover, 'amendmentType').trim().toUpperCase();
  if (entry.form === '13F-HR/A' && amendment !== 'RESTATEMENT' && amendment !== 'NEW HOLDINGS') {
    throw new Error('Amendement 13F non reconnu.');
  }
  const count = nonnegativeInteger(field(cover, 'tableEntryTotal'));
  const rows = blocks(table, 'infoTable');
  if (rows.length !== count) throw new Error('Table des positions 13F incomplète.');
  const scale = entry.filedOn < '2023-01-03' ? 1000 : 1;
  let total = 0;
  const positions = [];
  for (const row of rows) {
    const value = nonnegativeInteger(field(row, 'value'));
    total += value;
    const units = field(row, 'sshPrnamtType').trim();
    if (units !== 'SH' && units !== 'PRN') throw new Error('Unité 13F non reconnue.');
    if (units === 'PRN' || field(row, 'putCall').trim()) continue;
    const cusip = field(row, 'cusip').trim().toUpperCase();
    const issuer = decode(field(row, 'nameOfIssuer'));
    const security = decode(field(row, 'titleOfClass'));
    const quantity = nonnegativeInteger(field(row, 'sshPrnamt'));
    if (!/^[\dA-Z*@#]{9}$/.test(cusip) || !issuer || !security) throw new Error('Instrument 13F non reconnu.');
    if (quantity > 0) positions.push({ cusip, issuer, security, quantity, value: value * scale });
  }
  const tableValue = field(cover, 'tableValueTotal').trim();
  if (tableValue && total !== nonnegativeInteger(tableValue)) throw new Error('Total 13F incohérent.');
  return { positions, amendment };
}

async function secResponse(fetcher, url, signal) {
  const response = await fetcher(url, { headers, signal });
  if (!response.ok) throw new Error('EDGAR HTTP ' + response.status);
  return response;
}

async function readQuarter(fetcher, signal, [period, entries]) {
  entries.sort((a, b) => a.filedOn.localeCompare(b.filedOn) ||
    a.accepted.localeCompare(b.accepted) || a.accession.localeCompare(b.accession));
  const filings = [];
  const positions = new Map();
  for (const entry of entries) {
    const response = await secResponse(fetcher, entry.textUrl, signal);
    const report = readSubmission(await response.text(), entry);
    if (entry.form === '13F-HR' || report.amendment === 'RESTATEMENT') positions.clear();
    if (report.amendment === 'NEW HOLDINGS' && !filings.length) throw new Error('Dépôt 13F initial manquant.');
    for (const row of report.positions) {
      const prior = positions.get(row.cusip);
      if (prior) {
        prior.quantity += row.quantity;
        prior.value += row.value;
      } else {
        positions.set(row.cusip, { ...row });
      }
    }
    filings.push({ filedOn: entry.filedOn, url: entry.url, amendment: report.amendment });
  }
  return { reportDate: period, filings, positions };
}

function previousQuarter(period) {
  const year = Number(period.slice(0, 4));
  const month = period.slice(5, 7);
  const previous = { '03': '12-31', '06': '03-31', '09': '06-30', '12': '09-30' };
  return (month === '03' ? year - 1 : year) + '-' + previous[month];
}

function positionChanges(current, previous) {
  const changes = [];
  for (const cusip of new Set([...current.keys(), ...previous.keys()])) {
    const now = current.get(cusip);
    const before = previous.get(cusip);
    if (now?.quantity === before?.quantity) continue;
    const difference = now && before ? now.quantity - before.quantity : null;
    const change = !before ? 'appeared' : !now ? 'disappeared' : difference > 0 ? 'increased' : 'decreased';
    const size = Math.max(now?.value ?? 0, before?.value ?? 0);
    changes.push({ ...(now ?? before), change, difference, size });
  }
  return changes.sort((a, b) => b.size - a.size || a.cusip.localeCompare(b.cusip)).slice(0, maxPositions)
    .map(({ size, ...row }) => row);
}

async function readManager(manager, fetcher, signal, fallback) {
  const index = await secResponse(fetcher, secData + '/submissions/CIK' + manager.cik + '.json', signal);
  const reports = filingsFromIndex(await index.json(), manager.cik);
  const latest = reports[0];
  if (!latest || latest[0] < fallback?.current.reportDate) throw new Error('Dernier trimestre 13F indisponible.');
  const prior = reports.find(([period]) => period === previousQuarter(latest[0]));
  const [current, previous] = await Promise.allSettled([
    readQuarter(fetcher, signal, latest),
    prior ? readQuarter(fetcher, signal, prior) : Promise.resolve(null),
  ]);
  if (current.status !== 'fulfilled') throw current.reason;
  const { positions: now, ...currentReport } = current.value;
  const { positions: before, ...previousReport } = previous.status === 'fulfilled' && previous.value ? previous.value : {};
  return {
    ...manager, status: before ? 'live' : 'partial', current: currentReport, previous: before ? previousReport : null,
    positions: [...now.values()].sort((a, b) => b.value - a.value || a.cusip.localeCompare(b.cusip)).slice(0, maxPositions),
    changes: before ? positionChanges(now, before) : null,
  };
}

const lastLive = new Map();
let active;
let cached;

function fallbackManager(manager, fallback) {
  return fallback ? { ...manager, ...fallback, status: 'stale' } : { ...manager, status: 'unavailable' };
}

export function referenceFunds() {
  return { status: 'stale', managers: managers.map(manager => fallbackManager(manager, reference[manager.cik])) };
}

async function refresh(fetcher, retained) {
  const signal = AbortSignal.timeout(6000);
  const fallbacks = managers.map(({ cik }) => retained.get(cik) ?? reference[cik]);
  const observed = await Promise.allSettled(managers.map((manager, index) => readManager(manager, fetcher, signal, fallbacks[index])));
  const checkedAt = new Date().toISOString();
  const rows = observed.map((result, index) => {
    const manager = managers[index];
    if (result.status === 'fulfilled') {
      const row = result.value;
      retained.set(manager.cik, { ...row, referenceCheckedOn: checkedAt.slice(0, 10) });
      return row;
    }
    return fallbackManager(manager, fallbacks[index]);
  });
  const status = rows.every(row => row.status === 'live') ? 'live'
    : rows.some(row => row.status === 'live' || row.status === 'partial') ? 'partial'
      : rows.some(row => row.status === 'stale') ? 'stale' : 'unavailable';
  return { status, checkedAt, managers: rows };
}

export async function getFunds(fetcher = fetch) {
  if (fetcher !== fetch) return refresh(fetcher, new Map());
  if (cached?.until > Date.now()) return cached.result;
  if (!active) {
    active = refresh(fetcher, lastLive).then(result => {
      const ttl = result.status === 'live' ? 6 * 60 * 60_000 : 5 * 60_000;
      cached = { result, until: Date.now() + ttl };
      return result;
    }).finally(() => { active = undefined; });
  }
  return active;
}
