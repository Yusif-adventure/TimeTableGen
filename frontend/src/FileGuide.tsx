import { useRef } from "react";
import { DialogIcon } from "./DialogIcon";

export function FileGuide() {
  const dialog = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button className="link" onClick={() => dialog.current?.showModal()}>File guide</button>
      <dialog ref={dialog} aria-labelledby="guide-title">
        <form method="dialog" className="dialog-heading">
          <DialogIcon kind="guide" />
          <h2 id="guide-title">File guide</h2>
          <button className="cross" aria-label="Close file guide" />
        </form>
        <p>Choose one official exam timetable up to 12 MB.</p>
        <h3>PDF</h3>
        <p>Use a PDF with selectable text. For a scanned timetable, ask for the original PDF or spreadsheet.</p>
        <h3>Excel (.xls or .xlsx)</h3>
        <p>Use a sheet with course codes, exam dates and start times. Include course titles, end times and exam modes where available.</p>
        <h3>After uploading</h3>
        <p>Add your courses, then check the dates and times against the latest official timetable before downloading.</p>
      </dialog>
    </>
  );
}
