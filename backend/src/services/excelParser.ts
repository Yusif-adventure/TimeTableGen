import * as XLSX from 'xlsx';
import { TimetableEntry } from '../types/timetable';
import {
  buildEntry,
  courseCodeRegex,
  dateRegex,
  normalizeWhitespace,
  parseDate,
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
    courseCode: guessColumnIndex(headerRow, [/course\s*code|unit code|subject\s*code|code/]) ?? -1,
    courseName: guessColumnIndex(headerRow, [/course\s*title|course\s*name|unit\s*name|subject\s*name|title|description/]) ?? -1,
    date: guessColumnIndex(headerRow, [/exam\s*date|date|day/]) ?? -1,
    time: guessColumnIndex(headerRow, [/exam\s*time|time|start.*end|duration/]) ?? -1,
    mode: guessColumnIndex(headerRow, [/exam\s*mode|mode|delivery|format|type|method/]) ?? -1,
  };
}

function isHeaderRow(row: string[]): boolean {
  const normalized = row.map((cell) => cell.toLowerCase());
  const hasTime = normalized.some((cell) => /\btime\b|\bstart\b/.test(cell));
  const hasCourseCode = normalized.some((cell) => /course\s*code|unit code|subject\s*code|\bcode\b/.test(cell));
  const hasCourseTitle = normalized.some((cell) => /course\s*title|course\s*name|unit\s*name|title|description/.test(cell));
  return hasTime && hasCourseCode && hasCourseTitle;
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
    const sheetDate = findDateFromRows(stringRows);
    let lastTimeText = '';
    let lastDateText = sheetDate || '';

    for (const row of dataRows) {
      const rowDate = parseDate(row.join(' ')) || '';
      const courseCode = row[columnMap.courseCode] || row[1] || row[0] || '';
      const courseName = row[columnMap.courseName] || row[2] || row[1] || '';
      const rawDate = (maybeDateCol != null && maybeDateCol >= 0 ? row[maybeDateCol] : '') || rowDate || '';
      const rawTime = (maybeTimeCol != null && maybeTimeCol >= 0 ? row[maybeTimeCol] : '') || row[0] || '';
      const dateText = rawDate || lastDateText;
      const timeText = rawTime || lastTimeText;
      const mode = row[columnMap.mode] || firstNonEmptyValue(row, modeCols) || '';

      const parsedDate = parseDate(dateText);
      const parsedTime = parseTimePair(timeText);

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
      lastTimeText = timeText;

      const entry = buildEntry({
        courseCode,
        courseName,
        date: parsedDate,
        startTime: parsedTime.startTime,
        endTime: parsedTime.endTime,
        mode,
      });

      if (entry) {
        entries.push(entry);
      }
    }
  });

  return entries;
}
