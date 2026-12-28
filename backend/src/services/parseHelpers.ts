import { TimetableEntry } from '../types/timetable';

export const courseCodeRegex = /\b[A-Z]{2,6}\s?\d{3,4}[A-Z]?\b/;
export const dateRegex = /\b(?:\d{4}[/-]\d{1,2}[/-]\d{1,2}|\d{1,2}[/-]\d{1,2}[/-](?:\d{4}|\d{2})|\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]{3,9},?\s+\d{4}|[A-Za-z]{3,9}\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4})\b/i;
export const timeRegex = /\b(\d{1,2}:\d{2})\s*(AM|PM)?\s*(?:-|–|—|to)\s*(\d{1,2}:\d{2})(?:\s*(AM|PM))?\b/i;
const singleTimeRegex = /^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?$/i;

export function normalizeWhitespace(text: string): string {
  return text?.toString().replace(/\s+/g, ' ').trim() ?? '';
}

export function isValidDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function parseDate(value: string | Date | number | null | undefined): string | null {
  const parsed = normalizeDate(value);
  return parsed && isValidDate(parsed) ? parsed : null;
}

function normalizeDate(value: string | Date | number | null | undefined): string | null {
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

function parseClock(time: string, meridiem?: string): string | null {
  const [hour, minute = 0] = time.split(':').map(Number);
  if (minute > 59 || hour > 23 || (meridiem && (hour < 1 || hour > 12))) return null;
  const hours = meridiem ? hour % 12 + (meridiem.toLowerCase() === 'pm' ? 12 : 0) : hour;
  return String(hours).padStart(2, '0') + ':' + String(minute).padStart(2, '0');
}

export function parseTimePair(value: string): { startTime: string; endTime: string } | null {
  const normalized = normalizeWhitespace(value);
  const range = normalized.match(timeRegex);
  if (range) {
    const endTime = parseClock(range[3], range[4]);
    let startTime = parseClock(range[1], range[2]);
    // A trailing PM commonly applies to both times, except across noon.
    if (!range[2] && range[4] && endTime) {
      const samePeriod = parseClock(range[1], range[4]);
      if (samePeriod && samePeriod < endTime) startTime = samePeriod;
    }
    return startTime && endTime ? { startTime, endTime } : null;
  }

  const single = normalized.match(singleTimeRegex);
  if (!single) return null;
  const time = parseClock(single[1] + ':' + (single[2] || '00'), single[3]);
  return time ? { startTime: time, endTime: time } : null;
}

export function buildEntry(fields: Partial<TimetableEntry>): TimetableEntry | null {
  if (!fields.courseCode || !fields.date || !fields.startTime) {
    return null;
  }

  return {
    courseCode: normalizeWhitespace(fields.courseCode).toUpperCase().replace(/\s+/, ' '),
    courseName: normalizeWhitespace(fields.courseName ?? ''),
    date: fields.date,
    startTime: fields.startTime,
    ...(fields.endTime ? { endTime: fields.endTime } : {}),
    mode: normalizeWhitespace(fields.mode ?? '') || 'TBA',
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
