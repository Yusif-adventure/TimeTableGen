const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { once } = require('node:events');
const XLSX = require('xlsx');
const PDFDocument = require('pdfkit');
const readPdf = require('pdf-parse');

process.env.SUPABASE_URL = '';
process.env.SUPABASE_SERVICE_ROLE_KEY = '';
process.env.FRONTEND_ORIGIN = '';
process.env.NODE_ENV = 'production';
const app = require('../dist/index').default;
const { parseTimetableText } = require('../dist/services/timetableParser');
const { parseTimetableExcel } = require('../dist/services/excelParser');
const { parseDate, parseTimePair } = require('../dist/services/parseHelpers');

const exam = {
  courseCode: 'MATH 101', courseName: 'Calculus', date: '2027-01-12',
  startTime: '09:00', endTime: '11:00', mode: 'In Person',
};

let server, origin;
before(async () => {
  server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  origin = 'http://127.0.0.1:' + server.address().port;
});
after(() => server?.close());

function post(route, body) {
  return fetch(origin + '/api/timetable/' + route, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
}

function upload(buffer, filename) {
  const body = new FormData();
  body.append('timetable', new Blob([buffer]), filename);
  return fetch(origin + '/api/timetable/upload', { method: 'POST', body });
}

function workbook(sheets, bookType = 'xlsx') {
  const book = XLSX.utils.book_new();
  for (const sheet of sheets) XLSX.utils.book_append_sheet(book, sheet);
  return XLSX.write(book, { type: 'buffer', bookType });
}

test('default startup serves the built frontend, API health and JSON API errors', async () => {
  const page = await fetch(origin);
  assert.match(await page.text(), /id="root"/);
  assert.equal((await (await fetch(origin + '/api/health')).json()).status, 'ok');
  assert.equal((await fetch(origin + '/api/unknown')).status, 404);
  assert.equal((await fetch(origin + '/api/metrics')).status, 503);
});

test('production allows the deployed UI to upload and preflight PDF exports', async () => {
  const http = require('node:http');
  const frontend = 'https://time-table-gen-m1kf.vercel.app';
  function request(method, path, source) {
    return new Promise((resolve, reject) => {
      const req = http.request(origin + '/api/timetable/' + path, {
        method,
        headers: {
          Host: 'time-table-gen-omega.vercel.app',
          Origin: source,
          ...(method === 'OPTIONS' ? {
            'Access-Control-Request-Method': 'POST',
            'Access-Control-Request-Headers': 'content-type',
          } : {}),
        },
      }, res => {
        res.resume();
        resolve(res);
      });
      req.on('error', reject);
      req.end();
    });
  }
  const preflight = await request('OPTIONS', 'export', frontend);
  assert.equal(preflight.statusCode, 204);
  assert.equal(preflight.headers['access-control-allow-origin'], frontend);
  assert.match(preflight.headers['access-control-allow-methods'], /POST/);
  assert.match(preflight.headers['access-control-allow-headers'], /content-type/i);
  const upload = await request('POST', 'upload', frontend);
  assert.equal(upload.headers['access-control-allow-origin'], frontend);
  const other = await request('OPTIONS', 'export', 'https://unrelated.example');
  assert.equal(other.headers['access-control-allow-origin'], undefined);
});

test('date and clock validation rejects impossible values and handles noon', () => {
  assert.equal(parseDate('31/04/2027'), null);
  assert.equal(parseDate('29/02/2028'), '2028-02-29');
  assert.equal(parseTimePair('25:30 - 26:00'), null);
  assert.equal(parseTimePair('08:72'), null);
  assert.deepEqual(parseTimePair('11:00 - 1:00 PM'), { startTime: '11:00', endTime: '13:00' });
  assert.deepEqual(parseTimePair('1:00 – 3:00 pm'), { startTime: '13:00', endTime: '15:00' });
  assert.equal(parseTimePair('12:00 AM').startTime, '00:00');
});

test('PDF text handles wrapped rows and never borrows data from a later exam', () => {
  const text = [
    'PSYC 100 No schedule', 'MATH 101 Calculus', '12th JANUARY 2027', '9:00 AM - 11:00 AM In Person',
    'CS 201 Programming 2027-01-13 1:00 PM - 3:00 PM Online',
  ].join('\n');
  for (let i = 0; i < 2; i++) {
    const entries = parseTimetableText(text);
    assert.equal(entries.length, 2);
    assert.deepEqual(entries[0], { ...exam, rawText: 'MATH 101 Calculus' });
    assert.equal(entries[1].courseName, 'Programming');
    assert.equal(entries[1].startTime, '13:00');
    assert.equal(entries[1].mode, 'Online');
  }
});

test('PDF upload keeps adjacent text columns separate', async () => {
  const doc = new PDFDocument();
  const parts = [];
  doc.on('data', part => parts.push(part));
  const end = once(doc, 'end');
  ['MATH 101', 'Calculus', '12/01/2027', '09:00 - 11:00', 'In Person'].forEach((value, i) => {
    doc.text(value, 40 + 100 * i, 100);
  });
  doc.end();
  await end;
  const response = await upload(Buffer.concat(parts), 'exams.pdf');
  assert.equal(response.status, 200);
  const { entries } = await response.json();
  assert.equal(entries.length, 1);
  const { rawText, ...entry } = entries[0];
  assert.deepEqual(entry, exam);
});

for (const format of ['xlsx', 'xls']) {
  test(format + ' upload reads standard dates, split times and invalid rows', async () => {
    const sheet = XLSX.utils.aoa_to_sheet([
      ['Date', 'Course Code', 'Course Title', 'Start Time', 'End Time', 'Mode'],
      [new Date(2027, 0, 12), 'MATH 101', 'Calculus', 9 / 24, 11 / 24, 'In Person'],
      ['31/02/2027', 'CS 201', 'Programming', '10:00', '12:00', 'Online'],
    ]);
    const response = await upload(workbook([sheet], format), 'exams.' + format);
    assert.deepEqual(await response.json(), { entries: [exam], warnings: [] });
  });
}

test('merged UG rows retain titles and times across sheets after a cover page', () => {
  const sheet = XLSX.utils.aoa_to_sheet([
    [], [null, 'Time', 'Course Code', 'Course Title', 'MAIN/CHS', 'ACC', 'Mode of Exams'],
    [null, 'Tuesday, 12 January 2027'],
    [null, '09:00 - 11:00', 'MATH 101', 'Calculus', '', '', 'In Person'],
    [null, null, 'MATH 102'],
  ]);
  sheet['!merges'] = ['D4:D5', 'G4:G5'].map(XLSX.utils.decode_range);
  const next = XLSX.utils.aoa_to_sheet([['13:00 - 15:00', 'CS 201', 'Programming', '', '', 'Online']]);
  const entries = parseTimetableExcel(workbook([XLSX.utils.aoa_to_sheet([['Cover']]), sheet, next]));
  assert.equal(entries.length, 3);
  assert.deepEqual(entries[0], exam);
  assert.deepEqual(entries[1], { ...exam, courseCode: 'MATH 102' });
  assert.equal(entries[2].date, exam.date);
  assert.equal(entries[2].startTime, '13:00');
});

test('generate filters entries by code', async () => {
  const entries = [exam, { ...exam, courseCode: 'CS 201' }];
  const response = await post('generate', { entries, selectedCodes: ['MATH 101'] });
  assert.deepEqual(await response.json(), { selected: [exam] });
});

test('invalid requests and oversized files are client errors', async () => {
  assert.equal((await post('generate', { entries: [null], selectedCodes: [] })).status, 400);
  for (const invalid of [null, { ...exam, date: '2027-02-29' }, { ...exam, startTime: '24:01' }]) {
    assert.equal((await post('export', { selectedEntries: [invalid] })).status, 400);
  }
  assert.equal((await upload('bad type', 'exam.txt')).status, 400);
  assert.equal((await upload(Buffer.alloc(12 * 1024 * 1024 + 1), 'exam.xls')).status, 413);
});

test('one exam exports on one page with a footer and can be re-uploaded', async () => {
  const result = await post('export', { selectedEntries: [exam] });
  assert.equal(result.headers.get('content-type'), 'application/pdf');
  const buffer = Buffer.from(await result.arrayBuffer());
  const pdf = await readPdf(new Uint8Array(buffer));
  assert.equal(pdf.numpages, 1);
  assert.match(pdf.text, /My exam timetable/);
  assert.match(pdf.text, /Page 1 of 1/);
  const { entries } = await (await upload(buffer, 'export.pdf')).json();
  assert.equal(entries.length, 1);
  const { rawText, ...entry } = entries[0];
  assert.deepEqual(entry, exam);
});

test('a PDF exported with an online exam imports repeatedly', async () => {
  const online = { ...exam, mode: 'Online' };
  const response = await post('export', { selectedEntries: [online] });
  const buffer = await response.arrayBuffer();
  for (let i = 0; i < 2; i++) {
    const result = await upload(buffer, 'online.pdf');
    assert.equal(result.status, 200);
    const { entries } = await result.json();
    assert.equal(entries[0].mode, 'Online');
  }
});

test('multipage export sorts exams and keeps footers on their pages', async () => {
  const selectedEntries = Array.from({ length: 20 }, (_, i) => ({
    ...exam, date: '2027-01-' + String(20 - i).padStart(2, '0'), courseCode: 'MATH ' + (120 - i),
  }));
  const response = await post('export', { selectedEntries });
  const pdf = await readPdf(new Uint8Array(await response.arrayBuffer()));
  assert.equal(pdf.numpages, 2);
  assert.match(pdf.text, /MATH 101.*Page 1 of 2.*MATH 120.*Page 2 of 2/s);
});

test('PDF imports single start times and wrapped modes without merging rows', async () => {
  const selectedEntries = [
    { ...exam, courseCode: 'TEST401', courseName: 'A LONG TITLE THAT WRAPS ACROSS TWO LINES', startTime: '15:30', endTime: undefined, mode: 'Onsite/Online using Sakai' },
    { ...exam, courseCode: 'TEST402', startTime: '07:30', endTime: undefined, mode: 'Onsite/Physical with Answer Booklet' },
  ];
  const pdf = await post('export', { selectedEntries });
  const response = await upload(Buffer.from(await pdf.arrayBuffer()), 'example.pdf');
  const { entries } = await response.json();
  assert.equal(entries.length, 2);
  for (const [index, expected] of selectedEntries.reverse().entries()) {
    assert.deepEqual(entries[index], { ...expected, endTime: expected.startTime, rawText: entries[index].rawText });
  }
});

test('PDF preserves ranges split before the dash and rejects invalid single times', () => {
  const entries = parseTimetableText('TEST101 Maths Jan 10, 2027 9:30 AM\n- 11:00 AM\nTEST102 Logic Jan 11, 2027 25:30');
  assert.equal(entries.length, 1);
  assert.equal(entries[0].endTime, '11:00');
});

test('PDF upload associates merged exam sessions with every row by position', async () => {
  const doc = new PDFDocument({ margin: 0 });
  const parts = [];
  doc.on('data', part => parts.push(part));
  const end = once(doc, 'end');
  const cell = (x, y, text) => doc.fontSize(9).text(text, x, y, { lineBreak: false });
  cell(100, 20, 'PROVISIONAL EXAMINATIONS TIMETABLE');
  cell(96, 80, 'MATH447');
  cell(175, 80, 'COMPLEX ANALYSIS');
  cell(440, 80, 'Onsite/Physical with');
  cell(440, 90, 'Answer Booklet');
  cell(96, 120, 'CHEM217/213');
  cell(175, 120, 'PHYSICAL CHEMISTRY I');
  cell(440, 120, 'Online');
  cell(96, 180, 'POLI441');
  cell(175, 180, 'POLITICAL ECONOMY');
  cell(440, 180, 'Take Home');
  cell(96, 200, 'TEST301/');
  cell(96, 210, 'DEMO311');
  cell(175, 200, 'WRAPPED');
  cell(175, 210, 'TITLE');
  cell(440, 210, 'Online');
  // Excel stores the merged labels after the course cells, out of order.
  cell(55, 190, '3:30 PM');
  cell(50, 150, 'SUNDAY, JANUARY 31, 2027');
  cell(55, 100, '11:30AM');
  cell(50, 50, 'SUNDAY, JANUARY 31, 2027');

  doc.addPage();
  cell(100, 20, 'FIRST SEMESTER EXAM TIMETABLE');
  cell(96, 100, 'MATH441');
  cell(175, 100, 'ADVANCED CALCULUS');
  cell(440, 100, 'Online');
  cell(96, 190, 'MATH441');
  cell(175, 190, 'ADVANCED CALCULUS');
  cell(440, 190, 'Online');
  cell(55, 110, '7:30 AM');
  cell(55, 185, '3:30 PM');
  cell(50, 55, 'MONDAY, FEBRUARY 9, 2027'); // printed weekday disagrees
  doc.end();
  await end;

  const response = await upload(Buffer.concat(parts), 'grouped.pdf');
  assert.equal(response.status, 200);
  const { entries, warnings, provisional } = await response.json();
  assert.equal(provisional, true);
  assert.equal(entries[0].review, undefined);
  assert.equal(entries[4].printedWeekday, 'MONDAY');
  assert.deepEqual(entries[4].review, { weekdayMismatch: true });
  assert.deepEqual(entries.map(e => [e.courseCode, e.date, e.startTime]), [
    ['MATH447', '2027-01-31', '11:30'], ['CHEM217/213', '2027-01-31', '11:30'],
    ['POLI441', '2027-01-31', '15:30'], ['TEST301/DEMO311', '2027-01-31', '15:30'],
    ['MATH441', '2027-02-09', '07:30'], ['MATH441', '2027-02-09', '15:30'],
  ]);
  assert.equal(entries[0].mode, 'Onsite/Physical with Answer Booklet');
  assert.equal(entries[1].courseName, 'PHYSICAL CHEMISTRY I');
  assert.equal(entries[3].courseName, 'WRAPPED TITLE');
  assert.match(warnings[0], /weekdays/);
});

test('provisional status is visible on the personal PDF and survives re-import', async () => {
  const selected = { ...exam, courseName: 'Black Monday' };
  for (const provisional of [false, true]) {
    const response = await post('export', { selectedEntries: [selected], provisional });
    const buffer = Buffer.from(await response.arrayBuffer());
    const pdf = await readPdf(new Uint8Array(buffer));
    assert.equal(pdf.text.includes('Provisional timetable'), provisional);
    const data = await (await upload(buffer, 'personal.pdf')).json();
    assert.equal(!!data.provisional, provisional);
    assert.deepEqual(data.entries.map(({ rawText, ...entry }) => entry), [selected]);
  }
});

test('plain PDF rows preserve printed weekday information separately from the title', () => {
  const [row] = parseTimetableText('TEST101 Logic Tuesday, Jan 10, 2027 9:30 AM');
  assert.equal(row.printedWeekday, 'Tuesday');
  assert.equal(row.courseName, 'Logic');
});

test('re-uploading a personal PDF preserves shared course codes and wrapped aliases', async () => {
  const selectedEntries = ['TEST301/302', 'TEST301/DEMO302/EXAM303'].map(courseCode => ({
    ...exam, courseCode, courseName: 'Example course',
  }));
  const pdf = await post('export', { selectedEntries });
  const response = await upload(Buffer.from(await pdf.arrayBuffer()), 'shared.pdf');
  const { entries } = await response.json();
  assert.deepEqual(entries.map(({ rawText, ...entry }) => entry), selectedEntries);
});

test('personalised timetable shows the student, date span and count and imports intact', async () => {
  const later = { ...exam, courseCode: 'CHEM 102', date: '2027-02-04' };
  const response = await post('export', { selectedEntries: [later, exam], studentName: '  Kɔfi Ɔfori  ' });
  assert.equal(response.status, 200);
  const bytes = Buffer.from(await response.arrayBuffer());
  const pdf = await readPdf(new Uint8Array(bytes));
  assert.equal(pdf.numpages, 1);
  assert.match(pdf.text, /Kɔfi Ɔfori’s exam timetable/);
  assert.match(pdf.text, /12 Jan 2027.*4 Feb 2027.*2 exams/s);
  assert.ok(pdf.text.indexOf('Generated with TimetableGen') > pdf.text.indexOf('CHEM 102'));
  const { entries } = await (await upload(bytes, 'personal.pdf')).json();
  assert.deepEqual(entries.map(({ rawText, ...entry }) => entry), [exam, later]);
});

test('PDF export rejects malformed names and treats whitespace as anonymous', async () => {
  for (const studentName of [123, 'a'.repeat(61), 'Two\nLines']) {
    assert.equal((await post('export', { selectedEntries: [exam], studentName })).status, 400);
  }
  const response = await post('export', { selectedEntries: [exam], studentName: '   ' });
  const pdf = await readPdf(new Uint8Array(await response.arrayBuffer()));
  assert.match(pdf.text, /My exam timetable/);
});

test('custom titles appear without a suffix and blank titles use the default', async () => {
  for (const timetableTitle of ["Mathematics Students' Timetable", 'Revic Owusu', '   ']) {
    const response = await post('export', { selectedEntries: [exam], timetableTitle });
    const bytes = Buffer.from(await response.arrayBuffer());
    const pdf = await readPdf(new Uint8Array(bytes));
    const expected = timetableTitle.trim() || 'My exam timetable';
    assert.equal(response.headers.get('content-disposition'), `attachment; filename="${expected}.pdf"`);
    assert.equal(pdf.info.Title, expected);
    assert.equal(pdf.text.trim().split('\n')[0], expected);
    const { entries } = await (await upload(bytes, 'custom.pdf')).json();
    assert.deepEqual(entries.map(({ rawText, ...row }) => row), [exam]);
  }
  const named = await post('export', { selectedEntries: [exam], timetableTitle: '  Kɔfi 2026/27.pdf  ' });
  assert.match(named.headers.get('content-disposition'), /filename\*=UTF-8''K%C9%94fi%202026-27\.pdf/);
  const invalid = await post('export', { selectedEntries: [exam], timetableTitle: 'One\nTwo' });
  assert.equal(invalid.status, 400);
});
