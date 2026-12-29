import { useEffect, useRef, useState } from "react";
import { clock, examDate, examTime } from "./Register";
import { DialogIcon } from "./DialogIcon";
import type { TimetableEntry as Exam } from "./types/timetable";
import { differences, type Change, type Selection } from "./revision";

function when(exam: Exam) {
  const printed = exam.printedWeekday;
  const date = printed ? examDate(exam).replace(/^\w+/, printed.slice(0, 1).toUpperCase() + printed.slice(1, 3).toLowerCase()) : examDate(exam);
  return `${date} · ${examTime(exam)}`;
}

export function checkLabel(exam: Exam) {
  const flags = exam.review;
  return [
    flags?.weekdayMismatch ? "weekday" : "",
    flags?.inconsistentYear ? "year" : "",
    flags?.unusualTime ? "time" : "",
  ].filter(Boolean).join(", ");
}

function Details({ exam }: { exam: Exam }) {
  return <>{exam.courseName} · {when(exam)} · {exam.mode}</>;
}

export function Changes({ changes, previousName }: { changes: Change[]; previousName: string }) {
  const [filter, setFilter] = useState("");
  const [limit, setLimit] = useState(15);
  const query = filter.toLowerCase().replace(/\s/g, "");
  const visible = changes.filter(({ before, after }) =>
    [before, after].some(e => e && (e.courseCode + e.courseName).toLowerCase().replace(/\s/g, "").includes(query)));
  const added = changes.filter(c => !c.before).length;
  const removed = changes.filter(c => !c.after).length;
  return (
    <details className="changes">
      <summary>Changes since {previousName} · {changes.length - added - removed} updated · {added} added · {removed} removed</summary>
      {changes.length > 0 ? (
        <>
          <label>Filter by course
            <input type="search" value={filter} onChange={e => { setFilter(e.target.value); setLimit(15); }} />
          </label>
          {!visible.length && <p>No matching changes.</p>}
          <ul>
            {visible.slice(0, limit).map(({ before, after }, index) => (
              <li key={index}>
                <strong>{(after ?? before)!.courseCode}</strong>{" "}
                <mark>{!before ? "Added" : !after ? "Removed" : differences(before, after).join(" / ") + " changed"}</mark>
                {before && <p>Before · <Details exam={before} /></p>}
                {after && <p>Now · <Details exam={after} /></p>}
              </li>
            ))}
          </ul>
          {limit < visible.length && <button className="link" onClick={() => setLimit(limit + 15)}>Show more changes</button>}
        </>
      ) : <p>The exam details are unchanged.</p>}
    </details>
  );
}

interface ReviewProps {
  item: Selection;
  onSave: (exam: Exam) => void;
  onClose: () => void;
}

export function Review({ item, onSave, onClose }: ReviewProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const { source, previous, value, missing } = item;
  const flags = source.review;
  const [date, setDate] = useState(value.date);
  const [start, setStart] = useState(value.startTime);
  const [end, setEnd] = useState(value.endTime === value.startTime ? "" : value.endTime ?? "");
  const [error, setError] = useState("");
  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  function useTimes(entry: Exam) {
    setDate(entry.date);
    setStart(entry.startTime);
    setEnd(entry.endTime === entry.startTime ? "" : entry.endTime ?? "");
    setError("");
  }

  function close() {
    dialog.current?.close();
    onClose();
  }

  return (
    <dialog ref={dialog} className="review" aria-labelledby="review-title" onCancel={onClose}>
      <div className="dialog-heading">
        <DialogIcon kind="review" />
        <h2 id="review-title">Review {source.courseCode}</h2>
        <button type="button" className="cross" aria-label="Close review" onClick={close} />
      </div>
      {missing && <p className="caution">{missing === "missing"
        ? "This exam is missing from the revision."
        : "Several sessions may match. No replacement was selected."} This is the older entry. Keep it only if confirmed, or remove it and search for a replacement.</p>}
      {previous && <div className="prior">
        <strong>Previous selection</strong>
        <p><Details exam={previous} /></p>
        <button className="link" onClick={() => useTimes(previous)}>Use previous date and time</button>
      </div>}
      <strong>{missing ? "Older file" : "Source file"}</strong>
      <p><Details exam={source} /></p>
      {flags && <div className="caution">
        {flags.weekdayMismatch && <p>The file says {source.printedWeekday}, but the date falls on {new Date(source.date).toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" })}.</p>}
        {flags.inconsistentYear && <p>The exam dates span different years. Check this year with your school.</p>}
        {flags.unusualTime && <p>This time is unusual. Check AM and PM against the official schedule.</p>}
      </div>}
      {flags?.suggestedDate && <button className="link suggestion" onClick={() => setDate(flags.suggestedDate!)}>
        Use {examDate({ ...source, date: flags.suggestedDate })} · matches printed weekday
      </button>}
      {flags?.suggestedStart && <button className="link suggestion" onClick={() => setStart(flags.suggestedStart!)}>
        Use {clock(flags.suggestedStart)} · used in other sessions
      </button>}
      <form className="review-form" onSubmit={event => {
        event.preventDefault();
        if (end && end <= start) {
          setError("Choose an end time after the start time, or leave it empty.");
          return;
        }
        onSave({ ...source, printedWeekday: undefined, date, startTime: start, endTime: end || undefined });
        close();
      }}>
        <label>Exam date<input type="date" min="0001-01-01" max="9999-12-31" required value={date} onChange={e => setDate(e.target.value)} /></label>
        <label>Start time<input type="time" required value={start} onChange={e => setStart(e.target.value)} /></label>
        <label>End (optional)<input type="time" value={end} onChange={e => setEnd(e.target.value)} /></label>
        {error && <p className="error" role="alert">{error}</p>}
        <div className="download-actions">
          <button className="action" type="submit">{missing ? "Confirm older entry" : "Confirm details"}</button>
          <button className="link" type="button" onClick={() => useTimes(source)}>Reset to source</button>
        </div>
      </form>
    </dialog>
  );
}
