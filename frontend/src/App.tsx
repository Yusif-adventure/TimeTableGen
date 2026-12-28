import { useMemo, useRef, useState } from "react";
import { TimetableEntry } from "./types/timetable";

function formatDisplayDate(dateString: string) {
  const [year, month, day] = dateString.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return date.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatTime12h(time24: string) {
  const [rawH, rawM] = time24.split(":").map(Number);
  if (Number.isNaN(rawH) || Number.isNaN(rawM)) return time24;
  const period = rawH >= 12 ? "PM" : "AM";
  const hour12 = rawH % 12 === 0 ? 12 : rawH % 12;
  return `${hour12}:${rawM.toString().padStart(2, "0")} ${period}`;
}

function formatTimeRange(startTime: string, endTime?: string) {
  if (endTime && endTime !== startTime) {
    return `${formatTime12h(startTime)} – ${formatTime12h(endTime)}`;
  }
  return formatTime12h(startTime);
}

function getEntryKey(entry: TimetableEntry) {
  return JSON.stringify([
    entry.courseCode, entry.courseName, entry.date, entry.startTime, entry.endTime, entry.mode,
  ]);
}

const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL || "").replace(/\/+$/, "");

function App() {
  const [entries, setEntries] = useState<TimetableEntry[]>([]);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [uploadedFileName, setUploadedFileName] = useState("");
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [isProcessing, setIsProcessing] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const searchActive = search.trim().length > 0;

  const filteredEntries = useMemo(() => {
    if (!searchActive) {
      return [];
    }
    const lowerSearch = search.trim().toLowerCase();
    const compactSearch = lowerSearch.replace(/\s+/g, "");
    return entries.filter((entry) => {
      // Hide already-selected entries from search results so the list stays clean
      if (selectedKeys.includes(getEntryKey(entry))) {
        return false;
      }
      const code = entry.courseCode.toLowerCase();
      const name = entry.courseName.toLowerCase();
      return (
        code.includes(lowerSearch) ||
        code.replace(/\s+/g, "").includes(compactSearch) ||
        name.includes(lowerSearch)
      );
    });
  }, [entries, search, searchActive, selectedKeys]);

  const hiddenMatchCount = useMemo(() => {
    if (!searchActive) return 0;
    const lowerSearch = search.trim().toLowerCase();
    const compactSearch = lowerSearch.replace(/\s+/g, "");
    return entries.filter((entry) => {
      if (!selectedKeys.includes(getEntryKey(entry))) return false;
      const code = entry.courseCode.toLowerCase();
      const name = entry.courseName.toLowerCase();
      return (
        code.includes(lowerSearch) ||
        code.replace(/\s+/g, "").includes(compactSearch) ||
        name.includes(lowerSearch)
      );
    }).length;
  }, [entries, search, searchActive, selectedKeys]);

  const selectedEntries = useMemo(
    () =>
      entries
        .filter((entry) => selectedKeys.includes(getEntryKey(entry)))
        .sort((a, b) => {
          const dateA = new Date(`${a.date}T${a.startTime}`);
          const dateB = new Date(`${b.date}T${b.startTime}`);
          return dateA.getTime() - dateB.getTime();
        }),
    [entries, selectedKeys],
  );

  const groupedByDate = useMemo(() => {
    const groups: { date: string; items: TimetableEntry[] }[] = [];
    for (const entry of selectedEntries) {
      const existing = groups[groups.length - 1];
      if (existing && existing.date === entry.date) {
        existing.items.push(entry);
      } else {
        groups.push({ date: entry.date, items: [entry] });
      }
    }
    return groups;
  }, [selectedEntries]);

  const handleFile = async (file: File) => {
    if (isProcessing) return;
    setError("");
    setWarnings([]);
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
      setWarnings(data.warnings || []);
      setSelectedKeys([]);
      setUploadedFileName(file.name);
      setSearch("");
    } catch {
      setError("Upload failed. Make sure the backend server is running and try again.");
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
    searchInputRef.current?.focus();
  };

  const removeEntry = (entry: TimetableEntry) => {
    const key = getEntryKey(entry);
    setSelectedKeys((current) => current.filter((item) => item !== key));
  };

  const handleExport = async () => {
    if (selectedEntries.length === 0) {
      setError("Select at least one course before exporting.");
      return;
    }

    setError("");
    setIsExporting(true);

    try {
      const response = await fetch(`${apiBaseUrl}/api/timetable/export`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ selectedEntries }),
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
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setError("PDF export failed. Make sure the backend server is running and try again.");
    } finally {
      setIsExporting(false);
    }
  };

  const resetAll = () => {
    setEntries([]);
    setSelectedKeys([]);
    setUploadedFileName("");
    setSearch("");
    setError("");
    setWarnings([]);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-white to-indigo-50/40 px-4 py-8 text-slate-900 sm:py-12">
      <div className="mx-auto w-full max-w-6xl">
        {/* Header */}
        <header className="mb-8 text-center">
          <div className="mx-auto mb-3 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow-md shadow-indigo-200">
            <svg
              className="h-6 w-6"
              fill="none"
              viewBox="0 0 24 24"
              strokeWidth={1.8}
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5"
              />
            </svg>
          </div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            Timetable<span className="text-indigo-600">Gen</span>
          </h1>
          <p className="mx-auto mt-2 max-w-xl text-sm text-slate-600 sm:text-base">
            Upload your official exam timetable, pick your courses, and download a
            clean personal schedule in seconds.
          </p>
        </header>

        {/* Alerts */}
        {error && (
          <div className="mb-6 flex items-start justify-between gap-3 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800 shadow-sm">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setError("")}
              className="text-red-500 transition hover:text-red-700"
              aria-label="Dismiss error"
            >
              ×
            </button>
          </div>
        )}

        {warnings.length > 0 && (
          <div className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 shadow-sm">
            {warnings.map((warning) => (
              <p key={warning}>{warning}</p>
            ))}
          </div>
        )}

        {entries.length === 0 ? (
          /* Upload Screen */
          <section className="mx-auto max-w-2xl rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm sm:p-10">
            <label
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                const file = e.dataTransfer.files?.[0];
                if (file) handleFile(file);
              }}
              className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-14 focus-within:ring-2 focus-within:ring-indigo-500 text-center transition ${
                isDragging
                  ? "border-indigo-500 bg-indigo-50/70"
                  : "border-slate-300 bg-slate-50/60 hover:border-indigo-400 hover:bg-indigo-50/30"
              }`}
            >
              <input
                type="file"
                accept=".pdf,.xls,.xlsx"
                disabled={isProcessing}
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) handleFile(file);
                }}
              />
              <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-100 text-indigo-600">
                {isProcessing ? (
                  <svg
                    className="h-7 w-7 animate-spin"
                    viewBox="0 0 24 24"
                    fill="none"
                  >
                    <circle
                      className="opacity-25"
                      cx="12"
                      cy="12"
                      r="10"
                      stroke="currentColor"
                      strokeWidth="4"
                    />
                    <path
                      className="opacity-75"
                      fill="currentColor"
                      d="M4 12a8 8 0 0 1 8-8v4a4 4 0 0 0-4 4H4z"
                    />
                  </svg>
                ) : (
                  <svg
                    className="h-7 w-7"
                    fill="none"
                    viewBox="0 0 24 24"
                    strokeWidth={1.7}
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M12 16.5V9.75m0 0 3 3m-3-3-3 3M6.75 19.5a4.5 4.5 0 0 1-1.41-8.775 5.25 5.25 0 0 1 10.233-2.33 3 3 0 0 1 3.758 3.848A3.752 3.752 0 0 1 18 19.5H6.75Z"
                    />
                  </svg>
                )}
              </div>
              <p className="text-base font-semibold text-slate-800">
                {isProcessing
                  ? "Parsing your timetable…"
                  : "Click to upload or drag & drop"}
              </p>
              <p className="mt-1 text-sm text-slate-500">
                Up to 12 MB. The server processes your file in memory and discards it.
              </p>
              <div className="mt-5 flex items-center gap-2">
                {["XLSX", "XLS", "PDF"].map((ext) => (
                  <span
                    key={ext}
                    className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-medium text-slate-600"
                  >
                    .{ext.toLowerCase()}
                  </span>
                ))}
              </div>
            </label>
          </section>
        ) : (
          /* Workspace Screen */
          <div className="space-y-6">
            {/* Loaded File Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-3.5 shadow-sm">
              <div className="flex min-w-0 items-center gap-3 text-sm [overflow-wrap:anywhere]">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
                  <svg
                    className="h-4 w-4"
                    fill="none"
                    viewBox="0 0 24 24"
                    strokeWidth={2.2}
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="m4.5 12.75 6 6 9-13.5"
                    />
                  </svg>
                </span>
                <div>
                  <p className="font-semibold text-slate-800">
                    {uploadedFileName || "Timetable loaded"}
                  </p>
                  <p className="text-xs text-slate-500">
                    {entries.length} exams indexed · {selectedEntries.length}{" "}
                    selected
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={resetAll}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                <svg
                  className="h-3.5 w-3.5"
                  fill="none"
                  viewBox="0 0 24 24"
                  strokeWidth={2}
                  stroke="currentColor"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M16.023 9.348h4.992v-.001M2.985 19.644v-4.992m0 0h4.992m-4.993 0 3.181 3.183a8.25 8.25 0 0 0 13.803-3.7M4.031 9.865a8.25 8.25 0 0 1 13.803-3.7l3.181 3.182"
                  />
                </svg>
                Upload new file
              </button>
            </div>

            <div className="grid gap-6 lg:grid-cols-12">
              {/* Left: Search & Add Courses */}
              <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-5 lg:self-start">
                <h2 className="text-lg font-semibold text-slate-900">
                  Add Courses
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  Search by code (e.g. <span className="font-medium text-slate-700">MATH 445</span>) or title.
                </p>

                <div className="relative mt-4">
                  <svg
                    className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                    fill="none"
                    viewBox="0 0 24 24"
                    strokeWidth={2}
                    stroke="currentColor"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="m21 21-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z"
                    />
                  </svg>
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        setSearch("");
                      }
                    }}
                    placeholder="Search course code or name..."
                    className="w-full rounded-2xl border border-slate-300 bg-slate-50/70 py-3 pl-10 pr-10 text-sm outline-none transition focus:border-indigo-500 focus:bg-white focus:ring-2 focus:ring-indigo-100"
                  />
                  {searchActive && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearch("");
                        searchInputRef.current?.focus();
                      }}
                      aria-label="Clear search"
                      className="absolute right-3 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-200 hover:text-slate-700"
                    >
                      ×
                    </button>
                  )}
                </div>

                {searchActive && (
                  <div className="mt-4">
                    {filteredEntries.length === 0 ? (
                      <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50 p-5 text-center text-sm text-slate-500">
                        {hiddenMatchCount > 0
                          ? `All ${hiddenMatchCount} matching course${hiddenMatchCount === 1 ? " is" : "s are"} already in your timetable.`
                          : "No matching courses found."}
                      </div>
                    ) : (
                      <div className="space-y-2.5">
                        <p className="text-xs font-medium text-slate-500">
                          {filteredEntries.length} match
                          {filteredEntries.length === 1 ? "" : "es"}
                          {hiddenMatchCount > 0
                            ? ` (${hiddenMatchCount} already added)`
                            : ""}
                        </p>
                        <div className="max-h-[420px] space-y-2.5 overflow-y-auto pr-1">
                          {filteredEntries.map((entry) => (
                            <div
                              key={getEntryKey(entry)}
                              className="group flex items-start justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 transition hover:border-indigo-300 hover:bg-indigo-50/30"
                            >
                              <div className="min-w-0 [overflow-wrap:anywhere]">
                                <p className="text-sm font-semibold text-slate-900">
                                  <span className="text-indigo-700">
                                    {entry.courseCode}
                                  </span>
                                  {entry.courseName ? (
                                    <span className="font-medium text-slate-700">
                                      {" "}
                                      — {entry.courseName}
                                    </span>
                                  ) : null}
                                </p>
                                <p className="mt-1 text-xs text-slate-500">
                                  {formatDisplayDate(entry.date)} ·{" "}
                                  {formatTimeRange(
                                    entry.startTime,
                                    entry.endTime,
                                  )}
                                </p>
                                <span className="mt-1.5 inline-block rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-medium text-slate-600">
                                  {entry.mode}
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => addEntry(entry)}
                                className="shrink-0 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-700"
                              >
                                Add
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {!searchActive && (
                  <p className="mt-4 rounded-2xl bg-slate-50 px-4 py-3 text-xs text-slate-500">
                    Start typing above to find courses. Added courses disappear
                    from search results automatically so each new search stays
                    focused.
                  </p>
                )}
              </section>

              {/* Right: Personal Timetable */}
              <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm lg:col-span-7">
                <div className="flex flex-col gap-4 border-b border-slate-100 pb-5 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <div className="flex items-center gap-2.5">
                      <h2 className="text-lg font-semibold text-slate-900">
                        My Examination Timetable
                      </h2>
                      <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
                        {selectedEntries.length}
                      </span>
                    </div>
                    <p className="mt-1 text-sm text-slate-500">
                      Sorted chronologically by exam date and time.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleExport}
                    disabled={selectedEntries.length === 0 || isExporting}
                    className="inline-flex items-center justify-center gap-2 rounded-2xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm shadow-indigo-200 transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-300 disabled:shadow-none"
                  >
                    {isExporting ? (
                      <>
                        <svg
                          className="h-4 w-4 animate-spin"
                          viewBox="0 0 24 24"
                          fill="none"
                        >
                          <circle
                            className="opacity-25"
                            cx="12"
                            cy="12"
                            r="10"
                            stroke="currentColor"
                            strokeWidth="4"
                          />
                          <path
                            className="opacity-75"
                            fill="currentColor"
                            d="M4 12a8 8 0 0 1 8-8v4a4 4 0 0 0-4 4H4z"
                          />
                        </svg>
                        Generating…
                      </>
                    ) : (
                      <>
                        <svg
                          className="h-4 w-4"
                          fill="none"
                          viewBox="0 0 24 24"
                          strokeWidth={2}
                          stroke="currentColor"
                        >
                          <path
                            strokeLinecap="round"
                            strokeLinejoin="round"
                            d="M3 16.5v2.25A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75V16.5M16.5 12 12 16.5m0 0L7.5 12m4.5 4.5V3"
                          />
                        </svg>
                        Download PDF
                      </>
                    )}
                  </button>
                </div>

                {selectedEntries.length === 0 ? (
                  <div className="mt-6 rounded-2xl border border-dashed border-slate-300 bg-slate-50/70 px-6 py-14 text-center">
                    <p className="text-sm font-medium text-slate-700">
                      Your timetable is empty
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Search and add courses to build your schedule.
                    </p>
                  </div>
                ) : (
                  <div className="mt-6 space-y-6">
                    {groupedByDate.map((group) => (
                      <div key={group.date}>
                        <div className="mb-2.5 flex items-center gap-2">
                          <span className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
                            {formatDisplayDate(group.date)}
                          </span>
                          <div className="h-px flex-1 bg-slate-100" />
                        </div>
                        <div className="space-y-2.5">
                          {group.items.map((entry) => (
                            <div
                              key={getEntryKey(entry)}
                              className="flex flex-col justify-between gap-3 rounded-2xl border border-slate-200 bg-slate-50/50 p-4 transition hover:border-slate-300 hover:bg-white sm:flex-row sm:items-center"
                            >
                              <div className="flex min-w-0 flex-col items-start gap-3.5 sm:flex-row">
                                <div className="shrink-0 rounded-xl bg-white px-3 py-2 text-center shadow-sm ring-1 ring-slate-200">
                                  <p className="text-xs font-bold text-indigo-700">
                                    {formatTimeRange(
                                      entry.startTime,
                                      entry.endTime,
                                    )}
                                  </p>
                                </div>
                                <div className="min-w-0 [overflow-wrap:anywhere]">
                                  <p className="text-sm font-semibold text-slate-900">
                                    {entry.courseCode}
                                    {entry.courseName ? (
                                      <span className="font-medium text-slate-700">
                                        {" "}
                                        — {entry.courseName}
                                      </span>
                                    ) : null}
                                  </p>
                                  <span className="mt-1.5 inline-block rounded-full bg-white px-2.5 py-0.5 text-[11px] font-medium text-slate-600 ring-1 ring-slate-200">
                                    {entry.mode}
                                  </span>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => removeEntry(entry)}
                                className="self-start rounded-xl border border-red-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-red-600 transition hover:border-red-300 hover:bg-red-50 sm:self-center"
                              >
                                Remove
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default App;
