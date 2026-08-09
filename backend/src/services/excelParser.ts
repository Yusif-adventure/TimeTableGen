import * as XLSX from 'xlsx';
import { TimetableEntry } from '../types/timetable';
import {
  buildEntry,
  courseCodeRegex,
  dateRegex,
  normalizeWhitespace,
  parseDate,
  parseSession,
  parseTimePair,
  guessColumnIndex,
  inferColumnIndexByContent,
  isTimeRange,
  findDateFromRows,
} from './parseHelpers';

function rowToStrings(row: any[]): string[] {
  return row.map((cell) => {
    if (cell instanceof Date) {
      return `${cell.getFullYear()}-${(cell.getMonth() + 1).toString().padStart(2, '0')}-${cell
        .getDate()
        .toString()
        .padStart(2, '0')}`;
    }
    return normalizeWhitespace(cell?.toString() ?? '');
  });
}

function inferHeaders(headerRow: string[]): Record<string, number> {
  return {
    courseCode: guessColumnIndex(headerRow, [/course\s*code|unit code|subject\s*code|code|crs\s*no/]) ?? -1,
    courseName: guessColumnIndex(headerRow, [/course\s*title|course\s*name|unit\s*name|subject\s*name|title|description/]) ?? -1,
    date: guessColumnIndex(headerRow, [/exam\s*date|date|day/]) ?? -1,
    time: guessColumnIndex(headerRow, [/exam\s*time|time|start.*end|duration/]) ?? -1,
    session: guessColumnIndex(headerRow, [/exam\s*mode|mode|delivery|format|type|method|session|morn\/?aft|morn|aft/]) ?? -1,
    courseClass: guessColumnIndex(headerRow, [/class|section|grp|group|tutorial|seminar/]) ?? -1,
    room: guessColumnIndex(headerRow, [/room|venue|location/]) ?? -1,
  };
}

export function detectUniversityFromExcel(buffer: Buffer): string | null {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellText: false, cellDates: true });
  const text = workbook.SheetNames
    .map((sheetName) => {
      const sheet = workbook.Sheets[sheetName];
      if (!sheet) return '';
      return XLSX.utils.sheet_to_csv(sheet);
    })
    .join('\n')
    .toUpperCase();

  if (
    text.includes('UNIVERSITY OF MINES AND TECHNOLOGY') ||
    text.includes('CRS NO') ||
    text.includes('COURSE NAME') ||
    /\bMORN\b/.test(text) ||
    /\bAFT\b/.test(text)
  ) {
    return 'University of Mines and Technology';
  }

  return null;
}

function isHeaderRow(row: string[]): boolean {
  const normalized = row.map((cell) => cell.toLowerCase());
  const hasTime = normalized.some((cell) => /\btime\b|\bstart\b/.test(cell));
  const hasSession = normalized.some((cell) => /session|morn\/?aft|morn|aft/.test(cell));
  const hasCourseCode = normalized.some((cell) => /course\s*code|unit code|subject\s*code|\bcode\b|crs\s*no/.test(cell));
  const hasCourseTitle = normalized.some((cell) => /course\s*title|course\s*name|unit\s*name|title|description/.test(cell));
  return (hasTime || hasSession) && hasCourseCode && hasCourseTitle;
}

function findHeaderRowIndex(rows: string[][]): number {
  for (let i = 0; i < Math.min(rows.length, 10); i += 1) {
    if (isHeaderRow(rows[i])) {
      return i;
    }
  }
  return 0;
}

function firstNonEmptyValue(row: string[], columns: number[]): string {
  for (const index of columns) {
    if (index >= 0 && row[index]?.trim()) {
      return row[index];
    }
  }
  return '';
}

function findModeColumns(headerRow: string[]): number[] {
  return headerRow
    .map((cell, index) => ({ cell: cell.toLowerCase(), index }))
    .filter(({ cell }) => /exam\s*mode|mode|delivery|format|type|method/.test(cell))
    .map(({ index }) => index);
}

export function parseTimetableExcel(buffer: Buffer): TimetableEntry[] {
  const workbook = XLSX.read(buffer, { type: 'buffer', cellText: false, cellDates: true });
  const entries: TimetableEntry[] = [];

  workbook.SheetNames.forEach((sheetName: string) => {
    const sheet = workbook.Sheets[sheetName];
    if (!sheet) return;

    const rows: any[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, raw: true, defval: '' });
    if (!rows || rows.length === 0) return;

    const stringRows = rows.map(rowToStrings);
    const headerIndex = findHeaderRowIndex(stringRows);
    const headerRow = stringRows[headerIndex];
    const columnMap = inferHeaders(headerRow);
    const modeCols = findModeColumns(headerRow);
    const dataRows = stringRows.slice(headerIndex + 1).filter((row) => row.some((cell) => cell.trim()));

    const maybeDateCol = columnMap.date < 0 ? inferColumnIndexByContent(dataRows, (value) => dateRegex.test(value)) : columnMap.date;
    const maybeTimeCol = columnMap.time < 0 ? inferColumnIndexByContent(dataRows, (value) => isTimeRange(value)) : columnMap.time;
    const maybeSessionCol = columnMap.session < 0 ? inferColumnIndexByContent(dataRows, (value) => /^(M|A|MORN|AFT|M\/A|MORN\/AFT)$/i.test(value)) : columnMap.session;
    const roomCol = columnMap.room;
    const classCol = columnMap.courseClass;
    const sheetDate = findDateFromRows(stringRows);
    let lastTimeText = '';
    let lastDateText = sheetDate || '';

    for (const row of dataRows) {
      const rowDate = parseDate(row.join(' ')) || '';
      const courseCode = row[columnMap.courseCode] || row[1] || row[0] || '';
      const courseName = row[columnMap.courseName] || row[2] || row[1] || '';
      const roomValue = roomCol >= 0 ? row[roomCol] : '';
      const classValue = classCol >= 0 ? row[classCol] : '';
      const sessionValue = maybeSessionCol != null && maybeSessionCol >= 0 ? row[maybeSessionCol] : '';
      const rawDate = (maybeDateCol != null && maybeDateCol >= 0 ? row[maybeDateCol] : '') || rowDate || '';
      const rawTime = (maybeTimeCol != null && maybeTimeCol >= 0 ? row[maybeTimeCol] : '') || '';
      const dateText = rawDate || lastDateText;
      const timeText = rawTime || lastTimeText;
      const mode = row[columnMap.mode] || sessionValue || firstNonEmptyValue(row, modeCols) || '';

      const parsedDate = parseDate(dateText);
      const parsedTime = parseTimePair(timeText) || (sessionValue ? parseSession(sessionValue) : null);

      if (!parsedDate || !parsedTime || !courseCode) {
        if (parsedDate) {
          lastDateText = dateText;
        }
        if (parsedTime) {
          lastTimeText = timeText;
        }

        if (!courseCode && parsedDate) {
          lastDateText = dateText;
          continue;
        }

        continue;
      }

      lastDateText = dateText;
      lastTimeText = timeText || lastTimeText;

      const entry = buildEntry({
        courseCode,
        courseName,
        date: parsedDate,
        startTime: parsedTime.startTime,
        endTime: parsedTime.endTime,
        courseClass: classValue,
        mode,
        room: roomValue,
      });

      if (entry) {
        entries.push(entry);
      }
    }
  });

  return entries;
}
