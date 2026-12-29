import pdfParse from 'pdf-parse';
import { parseGroupedPage } from './groupedTimetable';
import { TimetableEntry } from '../types/timetable';
import {
  buildEntry, courseCodeRegex, dateRegex, normalizeWhitespace, parseDate, parseTimePair, timeRegex,
} from './parseHelpers';

export async function parseTimetablePdf(buffer: Buffer, warnings: string[], metadata?: { provisional?: boolean }): Promise<TimetableEntry[]> {
  const grouped: TimetableEntry[] = [];
  const notices = new Set<string>();
  // PDF.js expects Uint8Array slice semantics, while Buffer.slice returns a view.
  const data = await pdfParse(new Uint8Array(buffer), {
    pagerender: async page => {
      const { items } = await page.getTextContent();
      if (metadata && /\bprovisional\b/i.test(items.slice(0, 10).map(item => item.str).join(' '))) {
        metadata.provisional = true;
      }
      const entries = parseGroupedPage(items, notices);
      if (entries === null) return renderTimetablePage(items);
      for (const entry of entries) grouped.push(entry);
      return '';
    },
  });
  warnings.push(...notices);
  return grouped.concat(parseTimetableText(data.text));
}

// The default pdf-parse renderer joins adjacent columns without a separator.
function renderTimetablePage(items: PdfTextItem[]): string {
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

// A generated PDF can wrap cross-listed codes at a slash. Keep all aliases
// in the code field so searching any of them still works after re-import.
const exportedCode = /^[A-Z]{2,6}\s?\d{3,4}[A-Z]?(?:\/[A-Z0-9]+)*(?:\([A-Z0-9]+\))?(?=\s|$)/;

function findCourse(line: string, isExport: boolean) {
  if (isExport) {
    const code = line.match(exportedCode);
    if (code) return code;
  }
  // A date such as "12 MAY 2027" must not start another exam.
  return line.replace(dateRegex, match => ' '.repeat(match.length)).match(courseCodeRegex);
}

// A PDF may list just the start. Prefer a complete range, even across lines.
const startOnly = /\b\d{1,2}:\d{2}(?:\s*[AP]M)?\b(?!\s*(?:[AP]M\b|[-–—]|to\b))/i;

export function parseTimetableText(rawText: string): TimetableEntry[] {
  // A personalised title or date summary is never an exam row.
  const header = 'Code Course Name Date Time Mode';
  const isExport = rawText.includes(header) && rawText.includes('TimetableGen');
  const text = isExport ? rawText.slice(rawText.indexOf(header) + header.length).replace(/\/[ \t]*\r?\n[ \t]*(?=[A-Z0-9])/g, '/') : rawText;
  const lines = text.split(/\r?\n/).map(normalizeWhitespace).filter(Boolean);
  const entries: TimetableEntry[] = [];

  for (let i = 0; i < lines.length; i++) {
    const course = findCourse(lines[i], isExport);
    if (!course) continue;

    // Allow wrapped rows but never borrow a missing date or time from the next course.
    let row = lines[i];
    let linesConsumed = 1;
    for (let j = i + 1; j < Math.min(lines.length, i + 6); j++) {
      if (dateRegex.test(row) && (timeRegex.test(row) ||
          (startOnly.test(row) && !/^(?:[-–—]|to\b)/i.test(lines[j])))) break;
      if (findCourse(lines[j], isExport)) break;
      row += ' ' + lines[j];
      linesConsumed++;
    }

    const dateMatch = row.match(dateRegex);
    const timePattern = timeRegex.test(row) ? timeRegex : startOnly;
    const timeMatch = row.match(timePattern);
    if (!dateMatch || !timeMatch) continue;
    const date = parseDate(dateMatch[0]);
    const times = parseTimePair(timeMatch[0]);
    if (!date || !times) continue;

    const weekday = isExport ? null : /\b(Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),?\s*$/i
      .exec(row.slice(0, dateMatch.index));
    const afterCode = row.slice(course.index! + course[0].length);
    const fields = afterCode.replace(dateRegex, '|').replace(timePattern, '|').split('|');
    const title = fields.shift()?.trim() ?? '';
    const courseName = weekday && title.endsWith(weekday[0].trim())
      ? title.slice(0, -weekday[0].trim().length).trim() : title;
    let mode = fields.join(' ').trim();
    if (isExport) {
      // The last column can wrap onto separate lines before the next code or footer.
      for (let j = i + linesConsumed; j < lines.length; j++) {
        if (findCourse(lines[j], isExport) || lines[j].startsWith('Generated with TimetableGen')) break;
        mode += ' ' + lines[j];
        linesConsumed++;
      }
    } else if (!mode) {
      const nextLine = lines[i + linesConsumed] ?? '';
      if (/^(?:in[ -]person|online|physical|face[ -]to[ -]face|written|practical|computer[ -]based|CBT|F2F|take[ -]home)$/i.test(nextLine)) {
        mode = nextLine;
      }
    }
    const entry = buildEntry({ courseCode: course[0], courseName, date, ...times, mode });
    if (entry) entries.push({ ...entry, rawText: lines[i], ...(weekday && { printedWeekday: weekday[1] }) });
  }
  return entries;
}
