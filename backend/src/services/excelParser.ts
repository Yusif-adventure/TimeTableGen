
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
  const rows: any[][] = XLSX.utils.sheet_to_json(sheet, {
    header: 1,
    raw: true,
    defval: '',
  });

  const stringRows = rows.map(rowToStrings);

  // Propagate top-left values across merged ranges so vertically merged
  // cells (e.g. course titles or exam modes spanning 2 rows) aren't blank.
  const merges = sheet['!merges'] ?? [];
  for (const merge of merges) {
    const topLeft = stringRows[merge.s.r]?.[merge.s.c];
    if (!topLeft) continue;

    for (let r = merge.s.r; r <= merge.e.r; r += 1) {
      if (!stringRows[r]) continue;
      // Only fill down vertically into the merge's start column (avoid
      // duplicating horizontal date/time headers across unrelated columns).
      if (r > merge.s.r && !stringRows[r][merge.s.c]) {
        stringRows[r][merge.s.c] = topLeft;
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
        /exam\s*date|date|day/,
      ]) ?? -1,

    time:
      guessColumnIndex(headerRow, [
        /exam\s*time|time|start.*end|duration/,
      ]) ?? -1,

    mode:
      guessColumnIndex(headerRow, [
        /exam\s*mode|mode|delivery|format|type|method/,
      ]) ?? -1,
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

  const hasCourseTitle = normalized.some((cell) =>
    /course\s*title|course\s*name|unit\s*name|title|description/.test(cell)
  );

  return hasTime && hasCourseCode && hasCourseTitle;
}

function findHeaderRowIndex(rows: string[][]): number {
  for (let i = 0; i < Math.min(rows.length, 15); i += 1) {
    if (isHeaderRow(rows[i])) {
      return i;
    }
  }

  return 0;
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

function parseStandardTimetableExcel(
  buffer: Buffer
): TimetableEntry[] {
  const workbook = XLSX.read(buffer, {
    type: 'buffer',
    cellText: false,
    cellDates: true,
  });

  const entries: TimetableEntry[] = [];

  workbook.SheetNames.forEach((sheetName) => {
    const sheet = workbook.Sheets[sheetName];

    if (!sheet) return;

    const stringRows = getSheetRows(sheet);

    if (!stringRows.length) return;

    const headerIndex = findHeaderRowIndex(stringRows);
    const headerRow = stringRows[headerIndex];

    const columnMap = inferHeaders(headerRow);
    const modeCols = findModeColumns(headerRow);

    const dataRows = stringRows
      .slice(headerIndex + 1)
      .filter((row) => row.some((cell) => cell.trim()));

    const maybeDateCol =
      columnMap.date < 0
        ? inferColumnIndexByContent(
            dataRows,
            (value) => dateRegex.test(value)
          )
        : columnMap.date;

    const maybeTimeCol =
      columnMap.time < 0
        ? inferColumnIndexByContent(
            dataRows,
            (value) => isTimeRange(value)
          )
        : columnMap.time;

    const sheetDate = findDateFromRows(stringRows);

    let lastTimeText = '';
    let lastDateText = sheetDate || '';

    for (const row of dataRows) {
      const rowDate = parseDate(row.join(' ')) || '';

      const courseCode =
        row[columnMap.courseCode] ||
        row[1] ||
        row[0] ||
        '';

      const courseName =
        row[columnMap.courseName] ||
        row[2] ||
        row[1] ||
        '';

      const rawDate =
        (maybeDateCol != null && maybeDateCol >= 0
          ? row[maybeDateCol]
          : '') ||
        rowDate ||
        '';

      const rawTime =
        (maybeTimeCol != null && maybeTimeCol >= 0
          ? row[maybeTimeCol]
          : '') ||
        row[0] ||
        '';

      const dateText = rawDate || lastDateText;
      const timeText = rawTime || lastTimeText;

      const mode =
        row[columnMap.mode] ||
        firstNonEmptyValue(row, modeCols) ||
        '';

      const parsedDate = parseDate(dateText);
      const parsedTime = parseTimePair(timeText);

      if (!parsedDate || !parsedTime || !courseCode) {
        if (parsedDate) lastDateText = dateText;
        if (parsedTime) lastTimeText = timeText;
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

function hasNewUGHeaders(rows: string[][]): boolean {
  return findUGColumnMap(rows) !== null;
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

function isNewUGLayout(rows: string[][]): boolean {
  return (
    hasNewUGHeaders(rows) ||
    hasNewUGCourseData(rows)
  );
}

// ======================================================
// 5. NEW UG FORMAT PARSER
// ======================================================

function parseNewUGTimetable(
  buffer: Buffer
): TimetableEntry[] {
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
  let lastColumnMap: UGColumnMap = DEFAULT_UG_COLUMNS;

  workbook.SheetNames.forEach((sheetName) => {
    const sheet = workbook.Sheets[sheetName];

    if (!sheet) return;

    const rows = getSheetRows(sheet);
    const detectedMap = findUGColumnMap(rows);
    if (detectedMap) {
      lastColumnMap = detectedMap;
    }
    const COL = detectedMap ?? lastColumnMap;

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

// ======================================================
// 6. MAIN EXCEL PARSER
// ======================================================

export function parseTimetableExcel(
  buffer: Buffer
): TimetableEntry[] {

  const workbook = XLSX.read(buffer, {
    type: 'buffer',
    cellText: false,
    cellDates: true,
  });

  if (!workbook.SheetNames.length) {
    return [];
  }

  const firstSheet = workbook.Sheets[
    workbook.SheetNames[0]
  ];

  if (!firstSheet) {
    return [];
  }

  const firstSheetRows = getSheetRows(firstSheet);

  // IMPORTANT:
  // Detect the new UG format BEFORE using the old parser.

  if (isNewUGLayout(firstSheetRows)) {
    console.log('Detected new University of Ghana timetable format.');

    const entries = parseNewUGTimetable(buffer);

    console.log(`New UG parser extracted ${entries.length} entries.`);

    return entries;
  }

  // Otherwise, use the original parser.
  console.log('Detected standard timetable format.');

  const entries = parseStandardTimetableExcel(buffer);

  console.log(`Standard parser extracted ${entries.length} entries.`);

  return entries;
}
