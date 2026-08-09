import { TimetableEntry } from '../types/timetable';

export const courseCodeRegex = /([A-Z]{2,5}\s?\d{3,4}[A-Z]?)/;
export const dateRegex = /(\d{1,2}(?:st|nd|rd|th)?[\/\-]\d{1,2}(?:st|nd|rd|th)?[\/\-]\d{2,4}|\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9},?\s+\d{4}|[A-Za-z]{3,9}\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4})/;
export const timeRegex = /(\d{1,2}:\d{2})\s*(AM|PM|am|pm)?\s*(?:-|–|to)\s*(\d{1,2}:\d{2})\s*(AM|PM|am|pm)?/;
export const singleTimeRegex = /^(\d{1,2})(?::(\d{2}))?\s*(AM|PM|am|pm)?$/;

export function normalizeWhitespace(text: string): string {
  return text?.toString().replace(/\s+/g, ' ').trim() ?? '';
}

export function parseDate(value: string | Date | number | null | undefined): string | null {
  if (value == null || value === '') {
    return null;
  }

  if (value instanceof Date) {
    return `${value.getFullYear()}-${(value.getMonth() + 1).toString().padStart(2, '0')}-${value
      .getDate()
      .toString()
      .padStart(2, '0')}`;
  }

  const normalized = normalizeWhitespace(value.toString())
    .replace(/,/g, '')
    .replace(/(\d+)(st|nd|rd|th)/gi, '$1');
  const monthNames: Record<string, string> = {
    jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', sept: '09', oct: '10', nov: '11', dec: '12'
  };

  let cleaned = normalized.replace(/^(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\s+/i, '');
  cleaned = cleaned.trim();

  const slashParts = cleaned.replace(/-/g, '/').split('/').map((part) => part.trim()).filter(Boolean);
  if (slashParts.length === 3) {
    const [first, second, third] = slashParts;
    if (/^\d{4}$/.test(first)) {
      return `${first}-${second.padStart(2, '0')}-${third.padStart(2, '0')}`;
    }
    const firstNum = Number(first);
    const secondNum = Number(second);
    const year = third.length === 2 ? `20${third}` : third;

    if (!Number.isNaN(firstNum) && !Number.isNaN(secondNum)) {
      if (firstNum <= 12 && secondNum > 12) {
        return `${year}-${firstNum.toString().padStart(2, '0')}-${secondNum.toString().padStart(2, '0')}`;
      }
      return `${year}-${secondNum.toString().padStart(2, '0')}-${firstNum.toString().padStart(2, '0')}`;
    }
  }

  const parts = cleaned.split(' ').filter(Boolean);
  if (parts.length === 3 || parts.length === 4) {
    if (parts.length === 4) {
      parts.shift();
    }

    const [first, second, third] = parts;
    let day = first;
    let monthText = second;
    let year = third;

    if (/^\d{1,2}$/.test(first) && monthNames[monthText.toLowerCase().slice(0, 3)]) {
      day = first.padStart(2, '0');
    } else if (/^\d{1,2}$/.test(second) && monthNames[first.toLowerCase().slice(0, 3)]) {
      day = second.padStart(2, '0');
      monthText = first;
    }

    const month = monthNames[monthText.toLowerCase().slice(0, 3)];
    if (month && /^\d{2,4}$/.test(year)) {
      year = year.length === 2 ? `20${year}` : year;
      return `${year}-${month}-${day.padStart(2, '0')}`;
    }
  }

  return null;
}

export function parseTimePair(value: string): { startTime: string; endTime: string } | null {
  const normalized = normalizeWhitespace(value);
  const rangeMatch = normalized.match(timeRegex);
  if (rangeMatch) {
    const parseSingle = (time: string, meridiem?: string) => {
      let [hours, minutes] = time.split(':').map((v) => Number(v));
      if (meridiem) {
        const key = meridiem.toLowerCase();
        if (key === 'pm' && hours < 12) hours += 12;
        if (key === 'am' && hours === 12) hours = 0;
      }
      return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`;
    };

    return {
      startTime: parseSingle(rangeMatch[1], rangeMatch[2]),
      endTime: parseSingle(rangeMatch[3], rangeMatch[4])
    };
  }

  const singleMatch = normalized.match(singleTimeRegex);
  if (singleMatch) {
    const hour = Number(singleMatch[1]);
    const minute = singleMatch[2] ? Number(singleMatch[2]) : 0;
    const meridiem = singleMatch[3];
    let hours = hour;
    if (meridiem) {
      const key = meridiem.toLowerCase();
      if (key === 'pm' && hours < 12) hours += 12;
      if (key === 'am' && hours === 12) hours = 0;
    }
    const formatted = `${hours.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')}`;
    return { startTime: formatted, endTime: formatted };
  }

  return null;
}

export function parseSession(value: string): { startTime: string; endTime: string } | null {
  const normalized = normalizeWhitespace(value).toUpperCase();
  if (/^M(?:ORN)?(?:\/AFT)?$/.test(normalized) || normalized === 'M') {
    return { startTime: '09:00', endTime: '12:00' };
  }
  if (/^(A(?:FT)?|MORN\/AFT)$/.test(normalized) || normalized === 'A') {
    return { startTime: '14:00', endTime: '17:00' };
  }
  return null;
}

export function buildEntry(fields: Partial<TimetableEntry>): TimetableEntry | null {
  if (!fields.courseCode || !fields.date || !fields.startTime || !fields.endTime) {
    return null;
  }

  return {
    courseCode: normalizeWhitespace(fields.courseCode).toUpperCase().replace(/\s+/, ' '),
    courseName: normalizeWhitespace(fields.courseName ?? ''),
    date: fields.date,
    startTime: fields.startTime,
    endTime: fields.endTime,
    courseClass: normalizeWhitespace(fields.courseClass ?? '' ) || undefined,
    mode: normalizeWhitespace(fields.mode ?? '') || undefined,
    room: normalizeWhitespace(fields.room ?? '') || undefined,
  };
}

export function guessColumnIndex(row: string[], patterns: RegExp[]): number | null {
  for (let i = 0; i < row.length; i += 1) {
    const value = normalizeWhitespace(row[i]).toLowerCase();
    if (!value) continue;
    if (patterns.some((pattern) => pattern.test(value))) {
      return i;
    }
  }
  return null;
}

export function inferColumnIndexByContent(rows: string[][], validator: (value: string) => boolean, threshold = 0.5): number | null {
  let bestColumn: number | null = null;
  let bestScore = 0;

  for (let col = 0; col < (rows[0]?.length ?? 0); col += 1) {
    let matches = 0;
    let total = 0;

    for (let row = 0; row < rows.length; row += 1) {
      const cell = normalizeWhitespace(rows[row][col] ?? '');
      if (!cell) continue;
      total += 1;
      if (validator(cell)) matches += 1;
    }

    if (total > 0) {
      const score = matches / total;
      if (score > bestScore) {
        bestScore = score;
        bestColumn = col;
      }
    }
  }

  return bestScore >= threshold ? bestColumn : null;
}

export function isTimeRange(text: string): boolean {
  return timeRegex.test(normalizeWhitespace(text));
}

export function findDateFromRows(rows: string[][]): string | null {
  for (const row of rows) {
    for (const cell of row) {
      const parsed = parseDate(normalizeWhitespace(cell));
      if (parsed) {
        return parsed;
      }
    }
  }
  return null;
}

export function splitTimeRange(text: string): { startTime: string; endTime: string } | null {
  const normalized = normalizeWhitespace(text);
  const match = normalized.match(timeRegex);
  if (!match) return null;

  const parseSingle = (time: string, meridiem?: string) => {
    let [hours, minutes] = time.split(':').map((v) => Number(v));
    if (meridiem) {
      const key = meridiem.toLowerCase();
      if (key === 'pm' && hours < 12) hours += 12;
      if (key === 'am' && hours === 12) hours = 0;
    }
    return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`;
  };

  return {
    startTime: parseSingle(match[1], match[2]),
    endTime: parseSingle(match[3], match[4]),
  };
}
