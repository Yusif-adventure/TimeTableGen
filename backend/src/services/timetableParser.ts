import { TimetableEntry } from '../types/timetable';

const courseCodeRegex = /([A-Z]{2,5}\s?\d{3,4}[A-Z]?)/g;
const dateRegex = /(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}|\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})/g;
const timeRegex = /(\d{1,2}:\d{2})\s*(AM|PM|am|pm)?\s*(?:-|–|to)\s*(\d{1,2}:\d{2})\s*(AM|PM|am|pm)?/g;

function normalizeWhitespace(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function parseDate(value: string): string | null {
  const normalized = value.replace(/\s+/g, ' ').trim();
  const dateParts = normalized.replace(/-/g, '/').split('/');

  if (dateParts.length === 3) {
    const [day, month, year] = dateParts.map((part) => part.padStart(2, '0'));
    const fullYear = year.length === 2 ? `20${year}` : year;
    return `${fullYear}-${month}-${day}`;
  }

  const monthNames: Record<string, string> = {
    jan: '01', feb: '02', mar: '03', apr: '04', may: '05', jun: '06', jul: '07', aug: '08', sep: '09', sept: '09', oct: '10', nov: '11', dec: '12'
  };
  const parts = normalized.split(' ');
  if (parts.length === 3) {
    const day = parts[0].padStart(2, '0');
    const month = monthNames[parts[1].toLowerCase().slice(0, 3)];
    const year = parts[2].length === 2 ? `20${parts[2]}` : parts[2];
    if (month) {
      return `${year}-${month}-${day}`;
    }
  }

  return null;
}

function parseTimePair(value: string): { startTime: string; endTime: string } | null {
  const match = timeRegex.exec(value);
  if (!match) {
    return null;
  }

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
    endTime: parseSingle(match[3], match[4])
  };
}

function extractLines(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => normalizeWhitespace(line))
    .filter(Boolean);
}

export function parseTimetableText(rawText: string): TimetableEntry[] {
  const lines = extractLines(rawText);
  const entries: TimetableEntry[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const courseMatch = line.match(courseCodeRegex);
    if (!courseMatch) continue;

    const courseCode = courseMatch[0].toUpperCase().replace(/\s+/, ' ');
    const restOfLine = line.slice(line.indexOf(courseCode) + courseCode.length).trim();
    const courseName = restOfLine || lines[i + 1] || '';

    const windowLines = [line, lines[i + 1] || '', lines[i + 2] || '', lines[i + 3] || ''].join(' ');
    const dateMatch = windowLines.match(dateRegex);
    const timeMatch = timeRegex.exec(windowLines);
    const modeCandidate = windowLines.replace(courseCode, '').replace(dateMatch?.[0] ?? '', '').replace(timeMatch?.[0] ?? '', '').trim();

    const dateText = dateMatch?.[0] ?? '';
    const parsedDate = parseDate(dateText);
    const parsedTimes = timeMatch ? parseTimePair(timeMatch[0]) : null;

    if (!parsedDate || !parsedTimes) {
      continue;
    }

    const mode = modeCandidate
      .replace(/\b(AM|PM|am|pm)\b/g, '')
      .replace(/\b(?:\d{1,2}:\d{2})\b/g, '')
      .replace(/[-–to]/g, '')
      .replace(dateText, '')
      .replace(courseCode, '')
      .replace(courseName, '')
      .replace(/\s+/g, ' ')
      .trim();

    entries.push({
      courseCode,
      courseName: normalizeWhitespace(courseName),
      date: parsedDate,
      startTime: parsedTimes.startTime,
      endTime: parsedTimes.endTime,
      mode: mode || 'TBA',
      rawText: line
    });
  }

  return entries;
}
