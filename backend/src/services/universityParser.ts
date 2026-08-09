import { TimetableEntry } from '../types/timetable';
import { normalizeWhitespace, parseDate } from './parseHelpers';

const umtSessionPattern = /(?:MORN(?:\/AFT)?|AFT|M\/A|M)$/i;

export function detectUniversityFromText(rawText: string): string | null {
  const normalized = rawText.toUpperCase();
  const hasUmtHeader =
    normalized.includes('UNIVERSITY OF MINES AND TECHNOLOGY') ||
    normalized.includes('CRS NO') ||
    normalized.includes('COURSE NAME') ||
    normalized.includes('MORN') ||
    normalized.includes('AFT');
  return hasUmtHeader ? 'University of Mines and Technology' : null;
}

export function parseUmtTimetableText(rawText: string): TimetableEntry[] {
  const lines = rawText
    .split(/\r?\n/)
    .map(normalizeWhitespace)
    .filter(Boolean);

  const directEntries = lines.map(parseUmtLine).filter((entry): entry is TimetableEntry => entry !== null);
  if (directEntries.length > 0) {
    return directEntries;
  }

  const regexEntries = parseUmtRowsByFallback(lines);
  if (regexEntries.length > 0) {
    return regexEntries;
  }

  return parseUmtLooseLines(lines);
}

function parseUmtLine(line: string): TimetableEntry | null {
  const dateMatch = line.match(/^\d{1,2}-[A-Za-z]{3}-\d{2}/);
  if (!dateMatch) {
    return null;
  }

  const sessionMatch = line.match(/\b(?:MORN(?:\/AFT)?|AFT|M\/A|M)\b$/i);
  if (!sessionMatch) {
    return null;
  }

  const dateText = dateMatch[0];
  const sessionSegment = sessionMatch[0];
  const afterDate = normalizeWhitespace(line.slice(dateText.length).trim());
  const courseCodeMatch = afterDate.match(/^([A-Z]{1,5}\s*\d{2,4}\s*[A-Z]?)(\s+|$)/i);
  if (!courseCodeMatch) {
    return null;
  }

  const courseCode = courseCodeMatch[1].trim();
  const remaining = normalizeWhitespace(afterDate.slice(courseCodeMatch[0].length));
  const beforeSession = normalizeWhitespace(remaining.slice(0, remaining.length - sessionSegment.length).trim());

  const room = extractRoom(beforeSession);
  const courseName = normalizeWhitespace(beforeSession.replace(room, '').trim());

  const parsedDate = parseDate(dateText);
  if (!parsedDate || !courseName) {
    return null;
  }

  const { startTime, endTime } = mapSessionToTime(sessionSegment);

  return {
    courseCode: courseCode.replace(/\s+/g, ' ').toUpperCase(),
    courseName,
    date: parsedDate,
    startTime,
    endTime,
    mode: sessionSegment.toUpperCase(),
    room,
    rawText: line,
  };
}

function extractRoom(text: string): string {
  const tokens = text.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) {
    return '';
  }

  for (let i = tokens.length - 1; i >= 0; i -= 1) {
    const token = tokens[i];
    if (/^(?:SR|AUDITORIUM|HALL|LAB|ROOM|RM|CC|SR|MMB|FH|LB|STA|AUD|COURT|FIELD|BLOCK|B|P|L|[A-Z]{1,3}\d{1,3})$/i.test(token) || /\d/.test(token)) {
      let start = i;
      while (start > 0 && /^[A-Z0-9]{1,4}$/i.test(tokens[start - 1])) {
        start -= 1;
      }
      return tokens.slice(start, i + 1).join(' ');
    }
  }

  return tokens.slice(-2).join(' ');
}

function parseUmtRowsByFallback(lines: string[]): TimetableEntry[] {
  const entries: TimetableEntry[] = [];
  const rowRegex = /^([0-9]{1,2}-[A-Za-z]{3}-[0-9]{2})\s+([A-Z]{1,5}\s*\d{2,4}\s*[A-Z]?)\s+(.+?)\s+(?:[A-Z]{1,3}\s+[IVX]{1,4})\s+[0-9A-Z\-]+\s+.+?\s+([A-Z0-9 ]+?)\s+(MORN(?:\/AFT)?|AFT|M\/A|M)$/i;

  for (const line of lines) {
    const match = line.match(rowRegex);
    if (!match) continue;

    const [, dateText, courseCode, courseName, room, session] = match;
    const parsedDate = parseDate(dateText);
    if (!parsedDate) continue;

    const { startTime, endTime } = mapSessionToTime(session);
    entries.push({
      courseCode: courseCode.replace(/\s+/g, ' ').toUpperCase(),
      courseName: normalizeWhitespace(courseName),
      date: parsedDate,
      startTime,
      endTime,
      mode: session.toUpperCase(),
      room: normalizeWhitespace(room),
      rawText: line,
    });
  }

  return entries;
}

function parseUmtLooseLines(lines: string[]): TimetableEntry[] {
  const entries: TimetableEntry[] = [];

  for (const line of lines) {
    const dateMatch = line.match(/^([0-9]{1,2}-[A-Za-z]{3}-[0-9]{2})\s+/);
    if (!dateMatch) continue;

    const courseCodeMatch = line.match(/\s([A-Z]{1,5}\s*\d{2,4}\s*[A-Z]?)\s+/i);
    if (!courseCodeMatch) continue;

    const sessionMatch = line.match(/\b(MORN(?:\/AFT)?|AFT|M\/A|M)\b$/i);
    if (!sessionMatch) continue;

    const dateText = dateMatch[1];
    const courseCode = courseCodeMatch[1].trim();
    const courseNameStart = line.indexOf(courseCodeMatch[0]) + courseCodeMatch[0].length;
    const body = normalizeWhitespace(line.slice(courseNameStart, sessionMatch.index).trim());
    const room = extractRoom(body);
    const courseName = normalizeWhitespace(body.replace(room, '').trim());

    const parsedDate = parseDate(dateText);
    if (!parsedDate || !courseName) continue;

    const { startTime, endTime } = mapSessionToTime(sessionMatch[1]);
    entries.push({
      courseCode: courseCode.replace(/\s+/g, ' ').toUpperCase(),
      courseName,
      date: parsedDate,
      startTime,
      endTime,
      mode: sessionMatch[1].toUpperCase(),
      room,
      rawText: line,
    });
  }

  return entries;
}

function mapSessionToTime(session: string): { startTime: string; endTime: string } {
  const normalized = session.trim().toUpperCase();
  if (normalized.startsWith('M')) {
    return { startTime: '09:00', endTime: '12:00' };
  }
  if (normalized.startsWith('A')) {
    return { startTime: '14:00', endTime: '17:00' };
  }

  return { startTime: '00:00', endTime: '00:00' };
}
