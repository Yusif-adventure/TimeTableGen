const { test } = require('node:test');
const assert = require('node:assert/strict');
const { reviewTimetable } = require('../dist/services/reviewTimetable');
const { compareVersions, carrySelections, needsReview, differences } = require('../../frontend/src/revision.ts');

const exam = {
  courseCode: 'ABC201', courseName: 'Logic', date: '2031-05-07',
  startTime: '11:30', mode: 'In person', printedWeekday: 'Wednesday',
};
const select = source => ({ source, value: source });

test('corroborated suggestions keep the printed date and PM time intact', () => {
  const suspect = Object.freeze({
    ...exam, date: '2030-05-06', printedWeekday: 'TUESDAY', startTime: '23:30',
  });
  const [first, second] = reviewTimetable([suspect, exam]);
  assert.deepEqual(first, { ...suspect, review: {
    weekdayMismatch: true, inconsistentYear: true, suggestedDate: '2031-05-06',
    unusualTime: true, suggestedStart: '11:30',
  } });
  assert.equal(second.review, undefined);
  assert.ok(needsReview(select(first)));
  assert.ok(!needsReview({ ...select(first), reviewed: true }));
});

test('legitimate New Year transition is fine and a weekday alone cannot supply a year', () => {
  const results = reviewTimetable([
    { ...exam, date: '2030-12-31', printedWeekday: 'Tuesday' },
    { ...exam, date: '2031-01-01', printedWeekday: 'Wednesday' },
    { ...exam, date: '2031-01-02', printedWeekday: 'Saturday' },
  ]);
  assert.deepEqual(results.map(e => e.review), [undefined, undefined, { weekdayMismatch: true }]);
});

test('no correction is guessed for missing weekday evidence, leap days or several matching years', () => {
  const rows = reviewTimetable([
    { ...exam, date: '2032-02-29', printedWeekday: 'Saturday' },
    { ...exam, date: '2031-05-06', printedWeekday: undefined },
    { ...exam, date: '2031-05-07', printedWeekday: 'Friday' },
    { ...exam, date: '2038-05-07', printedWeekday: 'Friday' },
  ]);
  assert.ok(rows.slice(0, 3).every(e => e.review?.inconsistentYear && !e.review.suggestedDate));
  assert.equal(rows[3].review, undefined);
});

test('unusual starts, ends and backwards time ranges need review without inventing times', () => {
  const rows = reviewTimetable([
    { ...exam, startTime: '23:30' }, { ...exam, startTime: '05:59' },
    { ...exam, startTime: '19:00', endTime: '21:00' },
    { ...exam, startTime: '13:00', endTime: '10:00' },
    { ...exam, startTime: '06:00' },
  ]);
  assert.deepEqual(rows.map(e => e.review), [...Array(4).fill({ unusualTime: true }), undefined]);
});

test('cosmetic changes and omitted weekday labels preserve confirmed edits', () => {
  const revised = { ...exam, courseCode: 'ABC 201', courseName: 'LOGIC', printedWeekday: undefined, endTime: '11:30' };
  const { matched, changes } = compareVersions([exam], [revised]);
  assert.deepEqual(changes, []);
  const edit = { ...exam, startTime: '10:30' };
  const [carried] = carrySelections([{ source: exam, value: edit, reviewed: true }], matched, [revised], false);
  assert.equal(carried.value, edit);
  assert.equal(carried.source, revised);
  assert.ok(!needsReview(carried));
  assert.deepEqual(differences(exam, { ...exam, printedWeekday: 'Monday' }), ['Weekday']);
});

test('changed and missing rows stay selected for confirmation, new courses remain optional', () => {
  const revised = { ...exam, date: '2031-05-08', startTime: '12:00', courseName: 'Logic II', mode: 'Online' };
  const removed = { ...exam, courseCode: 'DEF202' };
  const added = { ...exam, courseCode: 'GHI203' };
  const { matched, changes } = compareVersions([exam, removed], [revised, added]);
  assert.deepEqual(changes, [{ before: exam, after: revised }, { before: removed, after: undefined }, { after: added }]);
  assert.deepEqual(differences(exam, revised), ['Date', 'Time', 'Course', 'Mode']);
  const items = carrySelections([select(exam), select(removed)], matched, [revised, added], true);
  assert.equal(items.length, 2);
  assert.ok(items.every(needsReview));
  assert.equal(items[0].previous, exam);
  assert.equal(items[0].value, revised);
  assert.equal(items[1].missing, 'missing');
  assert.equal(items[1].value, removed);
  const returned = { ...removed, startTime: '16:00' };
  const [restored] = carrySelections([items[1]], new Map(), [returned], false);
  assert.equal(restored.source, returned);
  assert.ok(needsReview(restored));
});

test('multiple sessions match unchanged slots first and keep ambiguous selections intact', () => {
  const second = { ...exam, startTime: '15:30' };
  const moved = { ...exam, startTime: '09:30' };
  const same = { ...second, courseCode: 'ABC 201' };
  const { matched } = compareVersions([exam, second], [moved, same]);
  assert.equal(matched.get(second), same);
  assert.equal(matched.get(exam), moved);
  const rows = [moved, second];
  const result = compareVersions([exam], rows);
  const [pending] = carrySelections([select(exam)], result.matched, rows, false);
  assert.equal(pending.missing, 'ambiguous');
  assert.equal(pending.value, exam);
  assert.ok(needsReview(pending));
  const missing = carrySelections([select(exam), select(second)], new Map(), [], false);
  const returning = carrySelections(missing, new Map(), [moved], false);
  assert.ok(returning.every(item => item.missing === 'ambiguous'));
});

test('a year change preserves each batch even if identical courses appear in reverse order', () => {
  const other = { ...exam, date: '2031-05-08' };
  const after = [{ ...other, date: '2032-05-08' }, { ...exam, date: '2032-05-07' }];
  const { matched, changes } = compareVersions([exam, other], after);
  assert.equal(changes.length, 2);
  assert.equal(matched.get(exam), after[1]);
  assert.equal(matched.get(other), after[0]);
  assert.ok(carrySelections([select(exam), select(other)], matched, after, false).every(needsReview));
});
