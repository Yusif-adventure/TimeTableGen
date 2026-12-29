import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { TimetableEntry } from "./types/timetable";
import { examDate, examLabel, examTime, Register, Sample } from "./Register";
import { carrySelections, compareVersions, differences, getEntryKey, needsReview, type Change, type Selection } from "./revision";
import { Changes, checkLabel, Review } from "./Review";
import { FileGuide } from "./FileGuide";
import { ThemeToggle } from "./ThemeToggle";

function TransferIcon({ download = false }) {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={download ? "M12 3v13m-5-5 5 5 5-5" : "M12 16V3m-5 5 5-5 5 5"} />
      <path d="M4 16v4h16v-4" />
    </svg>
  );
}

const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/+$/, "");

// A shared exam such as MATH353/333 should also match “math 333”.
// Keep the original label and a single selection for the entire row.
function matchesCode(code: string, query: string) {
  const compact = code.toLowerCase().replace(/\s+/g, "");
  if (compact.includes(query)) return true;
  if (!compact.includes("/")) return false;

  let prefix = "";
  for (const part of compact.split("/")) {
    const subject = part.match(/^[a-z]+/);
    if (subject) prefix = subject[0];
    else if (prefix && (prefix + part).includes(query)) return true;
  }
  return false;
}

const compactTitle = window.matchMedia("(max-width: 530px)");

function App() {
  const [entries, setEntries] = useState<TimetableEntry[]>([]);
  const [selections, setSelections] = useState<Selection[]>([]);
  const [editing, setEditing] = useState<Selection | null>(null);
  const [revision, setRevision] = useState<{ previousName: string; changes: Change[] } | null>(null);
  const [provisional, setProvisional] = useState(false);
  const revisionInput = useRef<HTMLInputElement>(null);
  const downloadDialog = useRef<HTMLDialogElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const [shortExample, setShortExample] = useState(compactTitle.matches);
  const [uploadedFileName, setUploadedFileName] = useState("");
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const exportRef = useRef<HTMLButtonElement>(null);
  const [notice, setNotice] = useState("");
  const loaded = entries.length > 0;
  const searchActive = search.trim().length > 0;

  useEffect(() => {
    const updateExample = () => setShortExample(compactTitle.matches);
    compactTitle.addEventListener("change", updateExample);
    return () => compactTitle.removeEventListener("change", updateExample);
  }, []);

  useEffect(() => {
    if (!loaded && !isProcessing && (error || warnings.length || notice)) fileInputRef.current?.focus();
  }, [loaded, isProcessing, error, warnings, notice]);

  useEffect(() => {
    if (loaded) searchInputRef.current?.focus();
  }, [loaded]);

  const selected = useMemo(() => new Set(selections.map(item => getEntryKey(item.source))), [selections]);
  const pending = selections.filter(needsReview);
  const flagged = useMemo(() => entries.filter(entry => entry.review).length, [entries]);
  const { filteredEntries, hiddenMatchCount } = useMemo(() => {
    const query = search.trim().toLowerCase();
    const compact = query.replace(/\s+/g, "");
    const filteredEntries: TimetableEntry[] = [];
    let hiddenMatchCount = 0;
    if (query) {
      for (const entry of entries) {
        if (matchesCode(entry.courseCode, compact) || entry.courseName.toLowerCase().includes(query)) {
          if (selected.has(getEntryKey(entry))) hiddenMatchCount++;
          else filteredEntries.push(entry);
        }
      }
    }
    return { filteredEntries, hiddenMatchCount };
  }, [entries, search, selected]);

  const selectedEntries = useMemo(() => selections.map(item => item.value).sort((a, b) =>
    a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime)), [selections]);
  const byValue = useMemo(() => new Map(selections.map(item => [item.value, item])), [selections]);

  const handleFile = async (file: File) => {
    if (isProcessing || isExporting) return;
    setError("");
    if (!loaded) setWarnings([]);
    setNotice("");
    if (file.size === 0 || file.size > 12 * 1024 * 1024) {
      setError("Choose a non-empty file up to 12 MB.");
      return;
    }

    const isPdf =
      file.type === "application/pdf" ||
      file.name.toLowerCase().endsWith(".pdf");
    const isExcel =
      file.type ===
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ||
      file.type === "application/vnd.ms-excel" ||
      file.name.toLowerCase().endsWith(".xlsx") ||
      file.name.toLowerCase().endsWith(".xls");
    if (!isPdf && !isExcel) {
      setError("Please upload a PDF or Excel (.xlsx / .xls) file.");
      return;
    }

    setIsProcessing(true);
    const formData = new FormData();
    formData.append("timetable", file);

    try {
      const response = await fetch(`${apiBaseUrl}/api/timetable/upload`, {
        method: "POST",
        body: formData,
      });

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        setError(response.status === 413
          ? "This file exceeds the server upload limit. Try a smaller file."
          : data.error || "Failed to process timetable.");
        return;
      }

      const data = await response.json();
      const unique = new Map<string, TimetableEntry>();
      for (const entry of data.entries) unique.set(getEntryKey(entry), entry);
      if (!unique.size) {
        const message = data.warnings?.[0] || "No exams found in this file.";
        if (loaded) setError(message + " Your timetable has been kept.");
        else setWarnings([message]);
        return;
      }
      const next = [...unique.values()];
      const isProvisional = data.provisional === true;
      if (loaded) {
        const { matched, changes } = compareVersions(entries, next);
        setRevision({ previousName: uploadedFileName, changes });
        setSelections(current => carrySelections(current, matched, next, isProvisional));
      }
      setEntries(next);
      setProvisional(isProvisional);
      setNotice(`${unique.size} exam${unique.size === 1 ? "" : "s"} found in ${file.name}.`);
      setWarnings(data.warnings || []);
      setUploadedFileName(file.name);
      setSearch("");
    } catch {
      setError("Upload failed. Check your connection and try again.");
    } finally {
      setIsProcessing(false);
    }
  };

  const addEntry = (entry: TimetableEntry) => {
    const key = getEntryKey(entry);
    if (selected.has(key)) return;
    setSelections(current => [...current, { source: entry, value: entry, provisional }]);
    setSearch("");
    setError("");
    setNotice(`Added ${examLabel(entry)}.`);
    searchInputRef.current?.focus();
  };

  const removeEntry = useCallback((entry: TimetableEntry, button: HTMLButtonElement) => {
    const buttons = Array.from(button.closest(".register")?.querySelectorAll<HTMLButtonElement>("button.cross") ?? []);
    const index = buttons.indexOf(button);
    (buttons[index + 1] ?? buttons[index - 1] ?? searchInputRef.current)?.focus();
    setNotice(`Removed ${examLabel(entry)}.`);
    setSelections(current => current.filter(item => item.value !== entry));
  }, []);

  useEffect(() => {
    if (loaded && error) document.getElementById("feedback")?.scrollIntoView({ block: "nearest" });
  }, [loaded, error]);

  const handleExport = async (timetableTitle: string) => {
    downloadDialog.current?.close();
    if (isExporting || isProcessing) return;
    if (pending.length) {
      setEditing(pending[0]);
      return;
    }
    if (selectedEntries.length === 0) {
      setError("Select at least one course before exporting.");
      return;
    }

    setError("");
    setNotice("");
    setIsExporting(true);

    try {
      const response = await fetch(`${apiBaseUrl}/api/timetable/export`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          selectedEntries, timetableTitle: timetableTitle.trim(),
          provisional: provisional || selections.some(item => item.provisional),
        }),
      });

      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        setError(data.error || "Could not generate PDF.");
        return;
      }

      if (!response.headers.get("content-type")?.includes("application/pdf")) {
        setError("The server did not return a PDF. Please try again.");
        return;
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      const filename = timetableTitle.trim().normalize().replace(/[<>:"/\\|?*]/g, "-").replace(/(?:\.pdf)?[. ]*$/i, "") || "My exam timetable";
      link.download = filename + ".pdf";
      document.body.appendChild(link);
      link.click();
      link.remove();
      setNotice("PDF download started.");
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setError("PDF export failed. Check your connection and try again.");
    } finally {
      setIsExporting(false);
    }
  };

  const resetAll = () => {
    setEntries([]);
    setSelections([]);
    setRevision(null);
    setProvisional(false);
    setEditing(null);
    setUploadedFileName("");
    setSearch("");
    setError("");
    setWarnings([]);
    setNotice("Timetable cleared. Choose a new file.");
  };

  const count = filteredEntries.length;
  const resultSummary = count
    ? `${count} match${count === 1 ? "" : "es"}${hiddenMatchCount ? `, ${hiddenMatchCount} already added` : ""}`
    : hiddenMatchCount
      ? "All matching exams are already in your timetable."
      : "No matches. Try another code or part of the title.";

  return (
    <>
      <header className="masthead">
        <div className="wrap">
          <div className="brand"><img src="/favicon.svg" width="34" height="32" alt="" />TimetableGen</div>
          {loaded ? (
            <div className="source">
              <span>{uploadedFileName}</span>
              <input ref={revisionInput} type="file" hidden accept=".pdf,.xls,.xlsx"
                onChange={event => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) handleFile(file);
                }} />
              <button className="link" onClick={() => revisionInput.current?.click()} disabled={isExporting || isProcessing}>
                {isProcessing ? "Comparing…" : "Upload revision"}
              </button>
              <button className="link" onClick={resetAll} disabled={isExporting || isProcessing}>Start over</button>
            </div>
          ) : <FileGuide />}
          <ThemeToggle />
        </div>
      </header>

      <main className="wrap">
        <div className="sr-only" role="status">
          {isProcessing ? "Reading timetable…" : isExporting ? "Generating PDF…" : notice}
        </div>
        {(error || (!loaded && warnings.length > 0)) && (
          <div id="feedback" className={error ? "feedback error" : "feedback"} role="alert">
            <div>
              {error}
              {!loaded && warnings.map((warning) => <p key={warning}>{warning}</p>)}
            </div>
            {error && <button className="cross" aria-label="Dismiss error" onClick={() => {
              setError("");
              (loaded ? exportRef : fileInputRef).current?.focus();
            }} />}
          </div>
        )}

        {loaded && (provisional || flagged > 0 || warnings.length > 0) && (
          <div className="source-note">
            {provisional && <strong>Provisional timetable. </strong>}
            {flagged > 0
              ? <span>{flagged.toLocaleString()} of {entries.length.toLocaleString()} exams flagged. Review the ones you select before downloading.</span>
              : provisional && "Confirm dates and times with your school."}
            {warnings.length > 0 && <details open={!flagged}>
              <summary>Source details</summary>
              {warnings.map(warning => <p key={warning}>{warning}</p>)}
            </details>}
          </div>
        )}
        {revision && <Changes key={uploadedFileName} {...revision} />}
        {editing && <Review item={editing} onClose={() => setEditing(null)} onSave={value => {
          setSelections(current => current.map(item => item === editing ? { ...item, value, reviewed: true } : item));
          setNotice(`Confirmed ${examLabel(value)}.`);
        }} />}

        {!loaded ? (
          <div className={isDragging ? "landing dragging" : "landing"}
            onDragOver={(event) => {
              event.preventDefault();
              if (!isProcessing) setIsDragging(true);
            }}
            onDragLeave={(event) => {
              if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) {
                setIsDragging(false);
              }
            }}
            onDrop={(event) => {
              event.preventDefault();
              setIsDragging(false);
              const file = event.dataTransfer.files[0];
              if (file) handleFile(file);
            }}>
            <section className="intro">
              <h1>Your exam<br />timetable</h1>
              <p>Upload the official timetable. Pick your courses and save your exam dates as a PDF.</p>
              <label className="picker">
                <input ref={fileInputRef} type="file" accept=".pdf,.xls,.xlsx"
                  disabled={isProcessing} className="sr-only"
                  aria-describedby={error || warnings.length ? "formats feedback" : "formats"}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    event.target.value = "";
                    if (file) handleFile(file);
                  }} />
                <span className="action">
                  <TransferIcon />
                  {isProcessing ? "Reading timetable…" : isDragging ? "Drop file here" : "Choose file"}
                </span>
                {!isProcessing && !isDragging && <span className="drop-hint" aria-hidden="true">or drop it here</span>}
              </label>
              <div id="formats">
                PDF, XLS or XLSX, up to 12 MB
                <p>Files are processed in memory and discarded.</p>
              </div>
            </section>
            <Sample />
          </div>
        ) : (
          <div className="workspace">
            <h1>My timetable</h1>
            <section className="finder" aria-label="Course search">
              <div className="finder-heading">
                <label htmlFor="search">Find a course</label>
                <span className="summary">{entries.length} exam{entries.length === 1 ? "" : "s"} in file</span>
              </div>
              <div className="search">
                <svg width="20" height="20" viewBox="0 0 24 24" stroke="currentColor"
                  fill="none" strokeWidth="1.8" aria-hidden="true">
                  <circle cx="10" cy="10" r="7" /><path d="m15 15 6 6" />
                </svg>
                <input type="text" id="search" ref={searchInputRef} value={search}
                  placeholder="Course code or title" autoComplete="off"
                  onChange={(event) => setSearch(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") setSearch("");
                  }} />
                {search && (
                  <button className="cross" aria-label="Clear search" onClick={() => {
                    setSearch("");
                    searchInputRef.current?.focus();
                  }} />
                )}
              </div>
              <p className="summary" role="status">
                {searchActive && resultSummary}
              </p>
              {count > 0 && (
                <ul className="results" key={search} aria-label="Matching exams">
                  {filteredEntries.map((entry) => (
                    <li key={getEntryKey(entry)}>
                      <div>
                        <strong>{entry.courseCode}</strong>
                        {entry.courseName}
                        <p>{examDate(entry)}<br />{examTime(entry)}</p>
                        <p>{entry.mode}</p>
                        {entry.review && <p><mark>Check {checkLabel(entry)}</mark></p>}
                      </div>
                      <button className="add" aria-label={`Add ${examLabel(entry)}`}
                        onClick={() => addEntry(entry)}><span aria-hidden="true">+</span> Add</button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section className="schedule" aria-label="Selected exams">
              {selectedEntries.length ? (
                <>
                  {pending.length > 0 && (
                    <div className="check-summary">
                      <strong>{pending.length} to review</strong>
                      <button type="button" className="link" disabled={isProcessing}
                        onClick={() => setEditing(pending[0])}>Review next exam</button>
                    </div>
                  )}
                  <Register entries={selectedEntries} onRemove={removeEntry}
                    keyForEntry={entry => getEntryKey(byValue.get(entry)!.source)} renderReview={entry => {
                    const item = byValue.get(entry)!;
                    const edits = differences(item.source, entry);
                    const fields = item.previous && differences(item.previous, item.source);
                    return (
                      <span className="row-review">
                        {item.missing && <mark>{item.missing === "missing" ? "Missing in revision" : "Check session"}</mark>}
                        {fields && <mark>{fields.length ? fields.join(" / ") + " changed" : "Revision"}</mark>}
                        {needsReview(item) && entry.review && <mark>Check {checkLabel(entry)}</mark>}
                        <button className="link" type="button" aria-haspopup="dialog" disabled={isProcessing || isExporting}
                          aria-label={`${needsReview(item) ? "Review" : "Edit"} ${examLabel(entry)}`}
                          onClick={() => setEditing(item)}>
                          {needsReview(item) ? "Review" : edits.length ? "Edited · Edit" : item.reviewed ? "Confirmed · Edit" : "Edit"}
                        </button>
                      </span>
                    );
                  }} />
                  <p className="reminder">Check these times against the official timetable before downloading.</p>
                </>
              ) : (
                <div className="empty">
                  <h2>No exams selected yet</h2>
                  <p>Search for a course, check its date and time, then choose <strong>Add</strong>. Your exams will appear here in date order.</p>
                </div>
              )}
            </section>
            <button ref={exportRef} className="action download" aria-haspopup="dialog"
              onClick={() => {
                if (isExporting || isProcessing) return;
                if (pending.length) {
                  setEditing(pending[0]);
                  return;
                }
                downloadDialog.current?.showModal();
                titleInput.current?.focus();
              }}
              disabled={!selectedEntries.length || isProcessing} aria-disabled={isExporting || undefined}>
              <TransferIcon download />
              {isExporting ? "Generating PDF…" : pending.length ? "Review before download" : "Download PDF"}
            </button>
            <dialog ref={downloadDialog} className="personalise"
              aria-labelledby="download-title">
              <div className="dialog-heading">
                <h2 id="download-title">Personalise your timetable</h2>
                <button type="button" className="cross" aria-label="Close"
                  onClick={() => downloadDialog.current?.close()} />
              </div>
              <form onSubmit={(event) => {
                event.preventDefault();
                handleExport(titleInput.current?.value ?? "");
              }}>
                <label htmlFor="timetable-title">Timetable title <span>(optional)</span></label>
                <input id="timetable-title" ref={titleInput} type="text" autoComplete="off"
                  maxLength={60} aria-describedby="download-help"
                  placeholder={shortExample ? "e.g. Yuif" : "e.g. Yuif or Mathematics Students' Timetable"} />
                <p id="download-help">This title will appear on your PDF and name the downloaded file.</p>
                <div className="download-actions">
                  <button className="action" type="submit"><TransferIcon download />Download PDF</button>
                  <button type="button" className="link" onClick={() => downloadDialog.current?.close()}>
                    Cancel
                  </button>
                </div>
              </form>
            </dialog>
          </div>
        )}
      </main>
    </>
  );
}

export default App;
