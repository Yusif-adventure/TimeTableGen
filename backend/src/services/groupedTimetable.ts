import { TimetableEntry } from '../types/timetable';
import { buildEntry, dateRegex, normalizeWhitespace, parseDate, parseTimePair } from './parseHelpers';

type Cell = { x: number; y: number; text: string };
type Row = { code: string; title: string[]; mode: string[]; y: number };

const codeCell = /^[A-Z]{2,6}\s?\d{3,4}[A-Z]?(?:\s*\/.*)?$/;
const dateHeading = /^(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),?\s+/i;
const modeStart = /^(?:on[- ]?site|off[- ]?site|online(?=$|\/)|physical(?=$| with)|take home|contact department)\b/i;
const tableLabel = /^(?:MAIN\/|CHS|ACC|MODE OF EXAMS|FY|Page \d+ of \d+|FINAL EXAMS TIMETABLE.*|\d+)$/i;

// In the Excel-generated timetable, PDF drawing order keeps the cells of a
// course together, but the merged day and time cells can come last on the page.
export function parseGroupedPage(items: PdfTextItem[], warnings: Set<string>): TimetableEntry[] | null {
  if (!items.some(item => /\b(?:examinations?|exams?)\s+timetable\b/i.test(item.str))) return null;

  const cells = items.map(({ str, transform }) => ({
    x: transform[4], y: transform[5], text: normalizeWhitespace(str),
  })).filter(cell => cell.text);
  const firstCode = cells.find(cell => codeCell.test(cell.text));
  if (!firstCode) return null;

  const dates: Cell[] = [];
  const times: Cell[] = [];
  for (const cell of cells) {
    if (cell.x >= firstCode.x) continue;
    if (dateHeading.test(cell.text) && dateRegex.test(cell.text)) dates.push(cell);
    if (/^\d{1,2}:\d{2}\s*[AP]M$/i.test(cell.text)) times.push(cell);
  }
  if (!dates.length || !times.length) return null;

  // PDF y coordinates increase upwards. A repeated date starts a new session,
  // even when its value equals the preceding date.
  dates.sort((a, b) => b.y - a.y);
  // The mode column is right of the title. Do not split a title such as
  // "Physical Chemistry" merely because its first word resembles a mode.
  const modeColumn = cells.reduce((right, cell) =>
    modeStart.test(cell.text) ? Math.max(right, cell.x) : right, firstCode.x);
  const modeBoundary = (firstCode.x + modeColumn) / 2;
  const rows: Row[] = [];
  let row: Row | undefined;
  for (const { x, y, text } of cells) {
    if (y > dates[0].y || tableLabel.test(text)) continue;
    if (Math.abs(x - firstCode.x) < 4) {
      if (row && (row.code.endsWith('/') || text.startsWith('('))) {
        row.code += text;
      } else if (codeCell.test(text)) {
        row = { code: text, title: [], mode: [], y };
        rows.push(row);
      }
    } else if (row && x > firstCode.x) {
      // Once the final column begins, wrapped lines belong to the mode.
      if (row.mode.length || (x > modeBoundary && modeStart.test(text))) row.mode.push(text);
      else row.title.push(text);
    }
  }

  const entries: TimetableEntry[] = [];
  const weekdays = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' });
  for (const [index, heading] of dates.entries()) {
    const bottom = dates[index + 1]?.y ?? -Infinity;
    const inSection = ({ y }: { y: number }) => y < heading.y && y > bottom;
    const slots = times.filter(inSection);
    const date = parseDate(heading.text.match(dateRegex)?.[0]);
    if (!date || !slots.length) {
      warnings.add('Some exam sessions had no readable date or time. Check the original timetable.');
      continue;
    }
    const weekday = weekdays.format(new Date(date));
    if (!heading.text.toLowerCase().startsWith(weekday.toLowerCase())) {
      warnings.add('Some weekdays disagree with the printed dates. The dates are shown as printed. Confirm the year with your school.');
    }
    for (const course of rows.filter(inSection)) {
      // A single date may span several merged time cells (e.g. separate batches).
      const slot = slots.reduce((a, b) => Math.abs(a.y - course.y) <= Math.abs(b.y - course.y) ? a : b);
      const time = parseTimePair(slot.text);
      if (!time) {
        warnings.add('Some exam times could not be read. Check the original timetable.');
        continue;
      }
      const entry = buildEntry({
        courseCode: course.code.replace(/\s*\/\s*/g, '/'),
        courseName: course.title.join(' '), mode: course.mode.join(' '),
        date, startTime: time.startTime,
      });
      if (entry) entries.push({ ...entry, printedWeekday: heading.text.match(dateHeading)![1] });
    }
  }
  return entries;
}
