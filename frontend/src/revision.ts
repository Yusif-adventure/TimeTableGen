import type { TimetableEntry as Exam } from "./types/timetable";

// Source rows are immutable. The personal copy can move to another day without
// changing its selection identity or becoming available in search a second time.
export interface Selection {
  source: Exam;
  value: Exam;
  reviewed?: boolean;
  previous?: Exam;
  missing?: "missing" | "ambiguous";
  provisional?: boolean;
}

export interface Change {
  before?: Exam;
  after?: Exam;
}

export function getEntryKey(entry: Exam) {
  return JSON.stringify([
    entry.courseCode, entry.courseName, entry.date, entry.startTime, entry.endTime, entry.mode,
  ]);
}

export const needsReview = (item: Selection) =>
  !item.reviewed && !!(item.source.review || item.previous || item.missing);

const code = (entry: Exam) => entry.courseCode.replace(/\s/g, "").toUpperCase();
const end = (entry: Exam) => entry.endTime || entry.startTime;
const text = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();
const session = (exam: Exam) => JSON.stringify([
  code(exam), text(exam.courseName), exam.date, exam.startTime, end(exam), text(exam.mode),
]);

export function differences(a: Exam, b: Exam) {
  const fields: string[] = [];
  if (a.date !== b.date) fields.push("Date");
  if (a.date === b.date && a.printedWeekday && b.printedWeekday &&
      text(a.printedWeekday) !== text(b.printedWeekday)) fields.push("Weekday");
  if (a.startTime !== b.startTime || end(a) !== end(b)) fields.push("Time");
  if (text(a.courseName) !== text(b.courseName) || code(a) !== code(b)) fields.push("Course");
  if (text(a.mode) !== text(b.mode)) fields.push("Mode");
  return fields;
}

function groupBy(exams: Exam[], keyOf: (exam: Exam) => string) {
  const groups = new Map<string, Exam[]>();
  for (const exam of exams) {
    const key = keyOf(exam);
    const group = groups.get(key);
    if (group) group.push(exam);
    else groups.set(key, [exam]);
  }
  return groups;
}

export function compareVersions(before: Exam[], after: Exam[]) {
  const remaining = new Set(after);
  const matched = new Map<Exam, Exam>();
  // Resolve only one-to-one matches. A year correction can affect every
  // batch of a course, including sessions with identical titles and modes.
  const course = (e: Exam) => JSON.stringify([code(e), text(e.courseName), text(e.mode)]);
  const slot = (e: Exam) => JSON.stringify([course(e), e.date.slice(5), e.startTime, end(e)]);
  for (const keyOf of [session, slot, course, code]) {
    const oldGroups = groupBy(before.filter(exam => !matched.has(exam)), keyOf);
    const newGroups = groupBy([...remaining], keyOf);
    for (const [key, oldRows] of oldGroups) {
      const newRows = newGroups.get(key);
      if (oldRows.length === 1 && newRows?.length === 1) {
        matched.set(oldRows[0], newRows[0]);
        remaining.delete(newRows[0]);
      }
    }
  }
  const changes: Change[] = [];
  for (const exam of before) {
    const next = matched.get(exam);
    if (!next || differences(exam, next).length) changes.push({ before: exam, after: next });
  }
  for (const exam of remaining) changes.push({ after: exam });
  return { matched, changes };
}

export function carrySelections(
  selected: Selection[], matched: Map<Exam, Exam>, after: Exam[], provisional: boolean,
): Selection[] {
  const groups = groupBy(after, code);
  const absent = groupBy(selected.filter(item => item.missing).map(item => item.source), code);
  const taken = new Set(selected.map(item => matched.get(item.source)));
  return selected.map(item => {
    let next = matched.get(item.source);
    const candidates = groups.get(code(item.source));
    // A course absent from a previous revision can return in a later file.
    if (item.missing && absent.get(code(item.source))?.length === 1 &&
        candidates?.length === 1 && !taken.has(candidates[0])) {
      next = candidates[0];
      taken.add(next);
    }
    if (!next) return { ...item, missing: candidates ? "ambiguous" : "missing", reviewed: false };
    if (!item.missing && !differences(item.source, next).length &&
        JSON.stringify(item.source.review) === JSON.stringify(next.review)) {
      return { ...item, source: next, value: item.value === item.source ? next : item.value, provisional };
    }
    return { source: next, value: next, previous: item.value, provisional };
  });
}
