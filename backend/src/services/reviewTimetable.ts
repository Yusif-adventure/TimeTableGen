import { TimetableEntry } from '../types/timetable';
import { isValidDate } from './parseHelpers';

const dayName = new Intl.DateTimeFormat('en-US', { weekday: 'long', timeZone: 'UTC' });
const dayMs = 86_400_000;
const unusual = (time: string) => time < '06:00' || time >= '21:00';

// Keep the source fields intact. Use distinct dates, not student or course counts:
// a single crowded session can otherwise outweigh the rest of the timetable.
export function reviewTimetable(entries: TimetableEntry[]): TimetableEntry[] {
  const dates = [...new Set(entries.map(e => e.date))].sort();
  if (!dates.length) return [];
  const years = new Set(dates.map(date => date.slice(0, 4)));
  const span = (Date.parse(dates[dates.length - 1]) - Date.parse(dates[0])) / dayMs;
  const splitYears = years.size > 1 && span > 180;
  const weekday = (date: string) => dayName.format(new Date(date)).toLowerCase();
  const confirmed = new Set(entries.filter(e =>
    e.printedWeekday && e.printedWeekday.toLowerCase() === weekday(e.date)
  ).map(e => e.date.slice(0, 4)));
  const starts = new Set(entries.map(e => e.startTime));

  return entries.map(entry => {
    const review: NonNullable<TimetableEntry['review']> = {};
    const year = entry.date.slice(0, 4);
    const printed = entry.printedWeekday?.toLowerCase();
    if (printed && weekday(entry.date) !== printed) review.weekdayMismatch = true;

    // A December/January transition is normal. Flag distant years, but only
    // suggest a replacement supported by another date and the printed weekday.
    if (splitYears && (!confirmed.has(year) || review.weekdayMismatch || confirmed.size > 1)) {
      review.inconsistentYear = true;
      const candidates = [...years].filter(other => other !== year)
        .map(other => other + entry.date.slice(4))
        .filter(date => isValidDate(date) && weekday(date) === printed);
      if (candidates.length === 1) review.suggestedDate = candidates[0];
    }

    const { startTime, endTime } = entry;
    if (unusual(startTime) || (endTime && (unusual(endTime) || endTime < startTime))) {
      review.unusualTime = true;
      const flipped = String((Number(startTime.slice(0, 2)) + 12) % 24).padStart(2, '0') + startTime.slice(2);
      if (unusual(startTime) && starts.has(flipped) && (!endTime || endTime === startTime || flipped < endTime)) {
        review.suggestedStart = flipped;
      }
    }
    return Object.keys(review).length ? { ...entry, review } : entry;
  });
}
