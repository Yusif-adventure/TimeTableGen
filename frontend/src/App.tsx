import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { TimetableEntry } from "./types/timetable";
import { examDate, examLabel, examTime, getEntryKey, Register, Sample } from "./Register";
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

function App() {
  const [entries, setEntries] = useState<TimetableEntry[]>([]);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [studentName, setStudentName] = useState("");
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
    if (!loaded && !isProcessing && (error || warnings.length || notice)) fileInputRef.current?.focus();
  }, [loaded, isProcessing, error, warnings, notice]);

  useEffect(() => {
    if (loaded) searchInputRef.current?.focus();
  }, [loaded]);

  const selected = useMemo(() => new Set(selectedKeys), [selectedKeys]);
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

  const selectedEntries = useMemo(
    () =>
      entries
        .filter((entry) => selected.has(getEntryKey(entry)))
        .sort((a, b) => {
          const dateA = new Date(`${a.date}T${a.startTime}`);
          const dateB = new Date(`${b.date}T${b.startTime}`);
          return dateA.getTime() - dateB.getTime();
        }),
    [entries, selected],
  );

  const handleFile = async (file: File) => {
    if (isProcessing) return;
    setError("");
    setWarnings([]);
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
      setEntries([...unique.values()]);
      if (unique.size) setNotice(`${unique.size} exam${unique.size === 1 ? "" : "s"} found in ${file.name}.`);
      setWarnings(data.warnings || []);
      setSelectedKeys([]);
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
    setSelectedKeys((current) =>
      current.includes(key) ? current : [...current, key],
    );
    setSearch("");
    setError("");
    setNotice(`Added ${examLabel(entry)}.`);
    searchInputRef.current?.focus();
  };

  const removeEntry = useCallback((entry: TimetableEntry, button: HTMLButtonElement) => {
    const buttons = Array.from(button.closest(".register")?.querySelectorAll("button") ?? []);
    const index = buttons.indexOf(button);
    (buttons[index + 1] ?? buttons[index - 1] ?? searchInputRef.current)?.focus();
    setNotice(`Removed ${examLabel(entry)}.`);
    const key = getEntryKey(entry);
    setSelectedKeys((current) => current.filter((item) => item !== key));
  }, []);

  useEffect(() => {
    if (loaded && error) document.getElementById("feedback")?.scrollIntoView({ block: "nearest" });
  }, [loaded, error]);

  const handleExport = async () => {
    if (isExporting) return;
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
        body: JSON.stringify({ selectedEntries, studentName: studentName.trim() }),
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
      link.download = "my-exams-timetable.pdf";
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
    setSelectedKeys([]);
    setUploadedFileName("");
    setStudentName("");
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
              <button className="link" onClick={resetAll} disabled={isExporting}>Change file</button>
            </div>
          ) : <FileGuide />}
          <ThemeToggle />
        </div>
      </header>

      <main className="wrap">
        <div className="sr-only" role="status">
          {isProcessing ? "Reading timetable…" : isExporting ? "Generating PDF…" : notice}
        </div>
        {(error || warnings.length > 0) && (
          <div id="feedback" className={error ? "feedback error" : "feedback"} role="alert">
            <div>
              {error}
              {warnings.map((warning) => <p key={warning}>{warning}</p>)}
            </div>
            {error && <button className="cross" aria-label="Dismiss error" onClick={() => {
              setError("");
              (loaded ? exportRef : fileInputRef).current?.focus();
            }} />}
          </div>
        )}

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
                  <details className="personalise">
                    <summary>{studentName.trim() ? `Name on PDF · ${studentName.trim()}` : "Add your name to the PDF"}</summary>
                    <label htmlFor="student-name">Name on PDF (optional)</label>
                    <input id="student-name" type="text" autoComplete="off" maxLength={60}
                      placeholder="Your name" value={studentName}
                      onChange={(event) => setStudentName(event.target.value)} />
                  </details>
                  <Register entries={selectedEntries} onRemove={removeEntry} />
                  <p className="reminder">Check these times against the official timetable before downloading.</p>
                </>
              ) : (
                <div className="empty">
                  <h2>No exams selected yet</h2>
                  <p>Search for a course, check its date and time, then choose <strong>Add</strong>. Your exams will appear here in date order.</p>
                </div>
              )}
            </section>
            <button ref={exportRef} className="action download" onClick={handleExport}
              disabled={!selectedEntries.length} aria-disabled={isExporting || undefined}>
              <TransferIcon download />
              {isExporting ? "Generating PDF…" : "Download PDF"}
            </button>
          </div>
        )}
      </main>
    </>
  );
}

export default App;
