import { TimetableEntry } from '../types/timetable';
import {
  buildEntry, courseCodeRegex, dateRegex, normalizeWhitespace, parseDate, parseTimePair, timeRegex,
} from './parseHelpers';

// The default pdf-parse renderer joins adjacent columns without a separator.
export async function renderTimetablePage(page: PdfTextPage): Promise<string> {
  const { items } = await page.getTextContent();
  let previousY: number | undefined;
  let text = '';
  for (const { str, transform } of items) {
    const y = transform[5];
    if (previousY !== undefined) text += Math.abs(previousY - y) < 1 ? ' ' : '\n';
    text += str;
    previousY = y;
  }
  return text;
}

function findCourse(line: string) {
  // A date such as "12 MAY 2027" must not start another exam.
  return line.replace(dateRegex, match => ' '.repeat(match.length)).match(courseCodeRegex);
}

export function parseTimetableText(rawText: string): TimetableEntry[] {
  const lines = rawText.split(/\r?\n/).map(normalizeWhitespace).filter(Boolean);
  const entries: TimetableEntry[] = [];

  for (let i = 0; i < lines.length; i++) {
    const course = findCourse(lines[i]);
    if (!course) continue;

    // Allow wrapped rows but never borrow a missing date or time from the next course.
    let row = lines[i];
    let linesConsumed = 1;
    for (let j = i + 1; j < Math.min(lines.length, i + 6); j++) {
      if (dateRegex.test(row) && timeRegex.test(row)) break;
      if (findCourse(lines[j])) break;
      row += ' ' + lines[j];
      linesConsumed++;
    }

    const dateMatch = row.match(dateRegex);
    const timeMatch = row.match(timeRegex);
    if (!dateMatch || !timeMatch) continue;
    const date = parseDate(dateMatch[0]);
    const times = parseTimePair(timeMatch[0]);
    if (!date || !times) continue;

    const afterCode = row.slice(course.index! + course[0].length);
    const fields = afterCode.replace(dateRegex, '|').replace(timeRegex, '|').split('|');
    const courseName = fields.shift()?.trim();
    let mode = fields.join(' ').trim();
    if (!mode) {
      const nextLine = lines[i + linesConsumed] ?? '';
      if (/^(?:in[ -]person|online|physical|face[ -]to[ -]face|written|practical|computer[ -]based|CBT|F2F|take[ -]home)$/i.test(nextLine)) {
        mode = nextLine;
      }
    }
    const entry = buildEntry({ courseCode: course[0], courseName, date, ...times, mode });
    if (entry) entries.push({ ...entry, rawText: lines[i] });
  }
  return entries;
}
