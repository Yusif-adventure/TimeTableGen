import * as XLSX from 'xlsx';
import { TimetableEntry } from '../types/timetable';

import {
  buildEntry,
  courseCodeRegex,
  normalizeWhitespace,
  parseDate,
  parseTimePair,
  guessColumnIndex,
  inferColumnIndexByContent,
  isTimeRange,
} from './parseHelpers';

// ======================================================
// 1. COMMON EXCEL HELPERS
// ======================================================

function excelCellToString(cell: any): string {
  if (cell === null || cell === undefined || cell === '') {
    return '';
  }

  // Handle Excel date/time cells.
  if (cell instanceof Date) {
    // Excel time-only cells can be represented as dates
    // using the 1899/1900 base date.
    if (cell.getFullYear() <= 1900) {
      const hours = cell.getHours().toString().padStart(2, '0');
      const minutes = cell.getMinutes().toString().padStart(2, '0');

      return `${hours}:${minutes}`;
    }

    return `${cell.getFullYear()}-${(cell.getMonth() + 1)
      .toString()
      .padStart(2, '0')}-${cell.getDate().toString().padStart(2, '0')}`;
  }

  // Excel can store time as a fraction of one day.
  // Example: 0.3125 = 07:30 AM.
  if (typeof cell === 'number' && cell >= 0 && cell < 1) {
    const totalMinutes = Math.round(cell * 24 * 60);
    const hours = Math.floor(totalMinutes / 60) % 24;
    const minutes = totalMinutes % 60;

    return `${hours.toString().padStart(2, '0')}:${minutes
      .toString()
      .padStart(2, '0')}`;
  }

  return normalizeWhitespace(String(cell));
}

function rowToStrings(row: any[]): string[] {
  return row.map(excelCellToString);
}

function getSheetRows(sheet: XLSX.WorkSheet): string[][] {
  if (!sheet['!ref']) return [];
  const { s, e } = XLSX.utils.decode_range(sheet['!ref']);
  if ((e.r - s.r + 1) * (e.c - s.c + 1) > 2_000_000) {
    throw new Error('Worksheet is too large to process.');
  }
  const rows: any[][] = XLSX.utils.sheet_to_json(sheet, {
    header: 1,
    raw: true,
    blankrows: true,
    defval: '',
  });

  const stringRows = rows.map(rowToStrings);

  // Propagate top-left values across merged ranges so vertically merged
  // cells (e.g. course titles or exam modes spanning 2 rows) aren't blank.
  const merges = sheet['!merges'] ?? [];
  for (const merge of merges) {
    const col = merge.s.c - s.c;
    const firstRow = merge.s.r - s.r;
    const topLeft = stringRows[firstRow]?.[col];
    if (!topLeft) continue;

    for (let r = firstRow + 1; r <= Math.min(e.r, merge.e.r) - s.r; r += 1) {
      if (!stringRows[r]) continue;
      // Only fill down vertically into the merge's start column (avoid
      // duplicating horizontal date/time headers across unrelated columns).
      if (!stringRows[r][col]) {
        stringRows[r][col] = topLeft;
      }
    }
  }

  return stringRows;
}

// ======================================================
// 2. OLD EXCEL FORMAT HELPERS
// ======================================================

function inferHeaders(headerRow: string[]): Record<string, number> {
  return {
    courseCode:
      guessColumnIndex(headerRow, [
        /course\s*code|unit code|subject\s*code|code/,
      ]) ?? -1,

    courseName:
      guessColumnIndex(headerRow, [
        /course\s*title|course\s*name|unit\s*name|subject\s*name|title|description/,
      ]) ?? -1,

    date:
      guessColumnIndex(headerRow, [
        /\bdate\b/,
      ]) ?? guessColumnIndex(headerRow, [/^day$/]) ?? -1,

    time:
      guessColumnIndex(headerRow, [
        /\bstart\b|^time$|^exam\s*time$|^time\s*range$/,
      ]) ?? -1,

    end: guessColumnIndex(headerRow, [/^end\b|^finish\b/]) ?? -1,
  };
}

function isHeaderRow(row: string[]): boolean {
  const normalized = row.map((cell) => cell.toLowerCase());

  const hasTime = normalized.some((cell) =>
    /\btime\b|\bstart\b/.test(cell)
  );

  const hasCourseCode = normalized.some((cell) =>
    /course\s*code|unit code|subject\s*code|\bcode\b/.test(cell)
  );

  return hasTime && hasCourseCode;
}

function findHeaderRowIndex(rows: string[][]): number {
  for (let i = 0; i < Math.min(rows.length, 15); i += 1) {
    if (isHeaderRow(rows[i])) {
      return i;
    }
  }

  return -1;
}

function firstNonEmptyValue(
  row: string[],
  columns: number[]
): string {
  for (const index of columns) {
    if (index >= 0 && row[index]?.trim()) {
      return row[index];
    }
  }

  return '';
}

function findModeColumns(headerRow: string[]): number[] {
  return headerRow
    .map((cell, index) => ({
      cell: cell.toLowerCase(),
      index,
    }))
    .filter(({ cell }) =>
      /exam\s*mode|mode|delivery|format|type|method/.test(cell)
    )
    .map(({ index }) => index);
}

// ======================================================
// 3. OLD EXCEL FORMAT PARSER
// ======================================================

function parseStandardSheet(rows: string[][], headerIndex: number): TimetableEntry[] {
  const entries: TimetableEntry[] = [];
  const header = rows[headerIndex] ?? [];
  const columns = inferHeaders(header);
  const modeCols = findModeColumns(header);
  const data = rows.slice(headerIndex + 1);
  const dateCol = columns.date >= 0 ? columns.date :
    inferColumnIndexByContent(data, value => !!parseDate(value));
  const timeCol = columns.time >= 0 ? columns.time :
    inferColumnIndexByContent(data, isTimeRange);
  const codeCol = columns.courseCode >= 0 ? columns.courseCode :
    inferColumnIndexByContent(data, value => courseCodeRegex.test(value)) ?? 1;

  let date: string | null = null;
  let time: ReturnType<typeof parseTimePair> = null;

  // Some sheets print the date once above the column labels.
  for (const row of rows.slice(0, headerIndex + 1)) {
    for (const cell of row) date = parseDate(cell) ?? date;
  }
  for (const row of data) {
    if (isHeaderRow(row)) continue;
    const dateCell = dateCol != null ? row[dateCol] : row.find(cell => parseDate(cell));
    if (dateCell) {
      const nextDate = parseDate(dateCell);
      if (nextDate !== date) time = null;
      date = nextDate;
    }
    const timeCell = row[timeCol ?? 0];
    if (timeCell) time = parseTimePair(timeCell);
    const code = row[codeCol];
    if (!date || !time || !code || (headerIndex < 0 && !courseCodeRegex.test(code))) continue;

    const end = row[columns.end];
    const endTime = end ? parseTimePair(end)?.startTime : time.endTime;
    if (!endTime) continue;
    const entry = buildEntry({
      courseCode: code,
      courseName: row[headerIndex < 0 ? codeCol + 1 : columns.courseName],
      date,
      startTime: time.startTime,
      endTime: endTime === time.startTime ? undefined : endTime,
      mode: firstNonEmptyValue(row, modeCols),
    });
    if (entry) entries.push(entry);
  }

  return entries;
}

// ======================================================
// 4. NEW UG FORMAT DETECTION
// ======================================================

interface UGColumnMap {
  time: number;
  courseCode: number;
  courseName: number;
  mainCHS: number;
  acc: number;
  mode: number;
}

const DEFAULT_UG_COLUMNS: UGColumnMap = {
  time: 0,       // A
  courseCode: 1, // B
  courseName: 2, // C
  mainCHS: 3,    // D
  acc: 4,        // E
  mode: 5,       // F
};

function findUGColumnMap(rows: string[][]): UGColumnMap | null {
  for (let headerIdx = 0; headerIdx < Math.min(rows.length, 25); headerIdx += 1) {
    const row = rows[headerIdx];
    const normalized = row.map((cell) =>
      normalizeWhitespace(cell)
        .toLowerCase()
        .replace(/\s+/g, ' ')
    );

    const mainCHS = normalized.findIndex((cell) => /main\s*\/\s*chs/.test(cell));
    const acc = normalized.findIndex((cell) => /^acc$/.test(cell));
    const mode = normalized.findIndex((cell) => /mode\s*of\s*exams?/.test(cell));

    if (mainCHS >= 3 && acc >= 0 && mode >= 0) {
      // Infer time / courseCode / courseName columns from actual data rows
      // AFTER the header row so both compact (A..F) and horizontally merged
      // (A:B, C:D, E:G, H, I:K, L:M/N) UG spreadsheets map accurately.
      let timeCol = -1;
      let courseCodeCol = -1;
      let courseNameCol = -1;

      const startsWithCourseCode = /^[A-Z]{2,6}\s?\d{3,4}[A-Z]?/;
      const sampleRows = rows.slice(headerIdx + 1, headerIdx + 61);

      for (const sample of sampleRows) {
        for (let c = 0; c < mainCHS; c += 1) {
          const val = normalizeWhitespace(sample[c] || '');
          if (!val) continue;

          if (courseCodeCol < 0 && startsWithCourseCode.test(val)) {
            courseCodeCol = c;
          } else if (
            courseCodeCol >= 0 &&
            c > courseCodeCol &&
            courseNameCol < 0 &&
            val.length > 0 &&
            !parseDate(val)
          ) {
            courseNameCol = c;
          }
        }
        if (courseCodeCol >= 0 && courseNameCol >= 0) break;
      }

      if (courseCodeCol > 0) {
        for (const sample of sampleRows) {
          for (let c = 0; c < courseCodeCol; c += 1) {
            const val = normalizeWhitespace(sample[c] || '');
            if (val && (parseTimePair(val) || parseDate(val))) {
              timeCol = c;
              break;
            }
          }
          if (timeCol >= 0) break;
        }
      }

      return {
        time: timeCol >= 0 ? timeCol : 0,
        courseCode: courseCodeCol >= 0 ? courseCodeCol : mainCHS - 2,
        courseName: courseNameCol >= 0 ? courseNameCol : mainCHS - 1,
        mainCHS,
        acc,
        mode,
      };
    }

    const time = normalized.findIndex((cell) => /^time$/.test(cell));
    const courseCode = normalized.findIndex((cell) => /^course\s*code$/.test(cell));
    const courseName = normalized.findIndex((cell) => /^course\s*title$/.test(cell));

    if (time >= 0 && courseCode >= 0 && courseName >= 0 && mainCHS >= 0 && acc >= 0 && mode >= 0) {
      return { time, courseCode, courseName, mainCHS, acc, mode };
    }
  }

  return null;
}

function hasNewUGCourseData(rows: string[][]): boolean {
  return rows.some((row) => {
    const code = normalizeWhitespace(row[DEFAULT_UG_COLUMNS.courseCode] || '');
    const title = normalizeWhitespace(row[DEFAULT_UG_COLUMNS.courseName] || '');
    const mode = normalizeWhitespace(row[DEFAULT_UG_COLUMNS.mode] || '');

    return (
      courseCodeRegex.test(code) &&
      title.length > 0 &&
      mode.length > 0
    );
  });
}

// Detect each sheet separately so a cover page or a standard sheet cannot
// override UG column detection on later pages.
export function parseTimetableExcel(buffer: Buffer): TimetableEntry[] {
  const workbook = XLSX.read(buffer, {
    type: 'buffer',
    cellText: false,
    cellDates: true,
  });
  const entries: TimetableEntry[] = [];

  // Preserve values and detected column positions across continuation sheets
  // (e.g. afternoon pages that omit the MAIN/CHS, ACC, MODE OF EXAMS header).
  let currentDate = '';
  let currentTime = '';
  let currentEndTime: string | undefined;
  let lastColumnMap: UGColumnMap | null = null;

  workbook.SheetNames.forEach((sheetName) => {
    const sheet = workbook.Sheets[sheetName];

    if (!sheet) return;

    const rows = getSheetRows(sheet);
    const header = findHeaderRowIndex(rows);
    const detectedMap = findUGColumnMap(rows) ??
      (header < 0 && hasNewUGCourseData(rows) ? DEFAULT_UG_COLUMNS : null);
    if (!detectedMap && (header >= 0 || !lastColumnMap)) {
      entries.push(...parseStandardSheet(rows, header));
      lastColumnMap = null;
      currentDate = currentTime = '';
      currentEndTime = undefined;
      return;
    }
    const COL = detectedMap ?? lastColumnMap ?? DEFAULT_UG_COLUMNS;
    lastColumnMap = COL;

    for (const row of rows) {
      // ------------------------------------------
      // DATE AND TIME
      // ------------------------------------------

      const timeCell = normalizeWhitespace(
        row[COL.time] || ''
      );

      if (timeCell) {
        const parsedDate = parseDate(timeCell);

        if (parsedDate) {
          currentDate = parsedDate;
          currentTime = '';
          currentEndTime = undefined;
          continue;
        }

        const parsedTime = parseTimePair(timeCell);

        if (parsedTime) {
          currentTime = parsedTime.startTime;
          currentEndTime =
            parsedTime.endTime && parsedTime.endTime !== parsedTime.startTime
              ? parsedTime.endTime
              : undefined;
        }
      }

      // ------------------------------------------
      // COURSE INFORMATION
      // ------------------------------------------

      const courseCode = normalizeWhitespace(
        row[COL.courseCode] || ''
      );

      const courseName = normalizeWhitespace(
        row[COL.courseName] || ''
      );

      if (
        !courseCode ||
        !courseCodeRegex.test(courseCode)
      ) {
        continue;
      }

      // ------------------------------------------
      // VALIDATE DATE AND TIME
      // ------------------------------------------

      if (!currentDate || !currentTime) {
        continue;
      }

      // ------------------------------------------
      // EXAMINATION MODE
      // ------------------------------------------

      const mode = normalizeWhitespace(
        row[COL.mode] || ''
      );

      // ------------------------------------------
      // CREATE ENTRY
      // ------------------------------------------

      const entry = buildEntry({
        courseCode,
        courseName,
        date: currentDate,
        startTime: currentTime,
        endTime: currentEndTime,
        mode,
      });

      if (entry) {
        entries.push(entry);
      }
    }
  });

  return entries;
}
