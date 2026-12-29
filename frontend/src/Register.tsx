import { Fragment, memo } from "react";
import { getEntryKey } from "./revision";
import type { TimetableEntry } from "./types/timetable";

const sample: TimetableEntry[] = [
  { date: "2027-01-12", startTime: "09:00", endTime: "11:00", courseCode: "DCIT 201", courseName: "Programming I", mode: "In person" },
  { date: "2027-01-12", startTime: "14:00", endTime: "16:00", courseCode: "MATH 223", courseName: "Calculus II", mode: "In person" },
  { date: "2027-01-14", startTime: "09:00", endTime: "11:00", courseCode: "STAT 221", courseName: "Introductory Probability", mode: "Online" },
  { date: "2027-01-18", startTime: "11:30", endTime: "13:30", courseCode: "ECON 211", courseName: "Microeconomics I", mode: "In person" },
];

const weekday = new Intl.DateTimeFormat("en-GB", { weekday: "short" });
const month = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric" });
const fullDate = new Intl.DateTimeFormat("en-GB", {
  weekday: "short", day: "numeric", month: "short", year: "numeric",
});

export function clock(time: string) {
  const [hour, minutes] = time.split(":");
  return `${Number(hour) % 12 || 12}:${minutes} ${Number(hour) >= 12 ? "pm" : "am"}`;
}

export function examTime({ startTime, endTime }: TimetableEntry) {
  return endTime && endTime !== startTime
    ? `${clock(startTime)} – ${clock(endTime)}`
    : clock(startTime);
}

export function examDate(entry: TimetableEntry) {
  return fullDate.format(new Date(entry.date + "T00:00"));
}

export function examLabel(entry: TimetableEntry) {
  return [entry.courseCode, entry.courseName, examDate(entry), examTime(entry), entry.mode]
    .filter(Boolean).join(", ");
}

interface RegisterProps {
  entries: TimetableEntry[];
  keyForEntry?: (entry: TimetableEntry) => string;
  renderReview?: (entry: TimetableEntry) => React.ReactNode;
  onRemove?: (entry: TimetableEntry, button: HTMLButtonElement) => void;
}

// Both the read-only example and the personal register use the same chronological layout.
export const Register = memo(function Register({ entries, onRemove, renderReview, keyForEntry = getEntryKey }: RegisterProps) {
  const groups = new Map<string, TimetableEntry[]>();
  for (const entry of entries) {
    const day = groups.get(entry.date);
    if (day) day.push(entry);
    else groups.set(entry.date, [entry]);
  }

  const dates = Array.from(groups.keys());
  return (
    <div className="register">
      {dates.map((date, index) => {
        const day = new Date(date + "T00:00");
        const newMonth = date.slice(0, 7) !== dates[index - 1]?.slice(0, 7);
        return (
          <Fragment key={date}>
            {newMonth && (
              <div className="month">
                <h2>{month.format(day)}</h2>
                {onRemove && index === 0 && (
                  <span>{entries.length} exam{entries.length === 1 ? "" : "s"} total</span>
                )}
              </div>
            )}
            <div className="day">
              <h3 aria-label={fullDate.format(day)}>
                <time dateTime={date}>
                  <span>{day.getDate()}</span> {weekday.format(day)}
                </time>
              </h3>
              <ul>
                {groups.get(date)?.map((entry) => (
                  <li className="exam" key={keyForEntry(entry)}>
                    <span className="time">{examTime(entry)}</span>
                    <span className="course">
                      <strong>{entry.courseCode}</strong>
                      {entry.courseName}
                      {renderReview?.(entry)}
                    </span>
                    <span className="mode">{entry.mode}</span>
                    {onRemove && (
                      <button type="button" className="cross" title={`Remove ${entry.courseCode}`}
                        aria-label={`Remove ${examLabel(entry)}`}
                        onClick={(event) => onRemove(entry, event.currentTarget)}
                      />
                    )}
                  </li>
                ))}
              </ul>
            </div>
          </Fragment>
        );
      })}
    </div>
  );
});

export function Sample() {
  return (
    <section className="sample" aria-labelledby="sample-title">
      <div className="paper">
        <h2 id="sample-title">Sample timetable</h2>
        <Register entries={sample} />
      </div>
    </section>
  );
}
