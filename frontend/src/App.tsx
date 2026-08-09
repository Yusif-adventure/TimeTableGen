import { useMemo, useState } from "react";
import { TimetableEntry } from "./types/timetable";

function formatDisplayDate(dateString: string) {
  const [year, month, day] = dateString.split("-").map(Number);
  const date = new Date(year, month - 1, day);
  return date.toLocaleDateString("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

const apiBaseUrl = import.meta.env.VITE_API_BASE_URL || "";

function App() {
  const [entries, setEntries] = useState<TimetableEntry[]>([]);
  const [selectedCodes, setSelectedCodes] = useState<string[]>([]);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [detectedUniversity, setDetectedUniversity] = useState<string | null>(
    null,
  );
  const [isProcessing, setIsProcessing] = useState(false);

  const searchActive = search.trim().length > 0;
  const filteredEntries = useMemo(() => {
    if (!searchActive) {
      return [];
    }
    const lowerSearch = search.toLowerCase();
    return entries.filter(
      (entry) =>
        entry.courseCode.toLowerCase().includes(lowerSearch) ||
        entry.courseName.toLowerCase().includes(lowerSearch),
    );
  }, [entries, search, searchActive]);

  const selectedEntries = useMemo(
    () => entries.filter((entry) => selectedCodes.includes(entry.courseCode)),
    [entries, selectedCodes],
  );

  const debugRows = useMemo(
    () =>
      entries.map((entry) => ({
        courseCode: entry.courseCode,
        date: entry.date,
        display: formatDisplayDate(entry.date),
      })),
    [entries],
  );

  const handleFile = async (file: File) => {
    setError("");
    setWarnings([]);
    setIsProcessing(true);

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
      setError("Please upload a PDF or Excel file.");
      setIsProcessing(false);
      return;
    }

    const formData = new FormData();
    formData.append("timetable", file);

    try {
      const response = await fetch(`${apiBaseUrl}/api/timetable/upload`, {
        method: "POST",
        body: formData,
      });

      if (!response.ok) {
        const data = await response.json();
        setError(data.error || "Failed to process timetable.");
        return;
      }

      const data = await response.json();
      setEntries(data.entries);
      setWarnings(data.warnings || []);
      setDetectedUniversity(data.university || null);
      setSelectedCodes([]);
    } catch (err) {
      setError("Upload failed. Try again.");
    } finally {
      setIsProcessing(false);
    }
  };

  const toggleSelection = (code: string) => {
    setSelectedCodes((current) =>
      current.includes(code)
        ? current.filter((item) => item !== code)
        : [...current, code],
    );
  };

  const addCourse = (code: string) => {
    setSelectedCodes((current) =>
      current.includes(code) ? current : [...current, code],
    );
    setSearch("");
  };

  const removeCourse = (code: string) => {
    setSelectedCodes((current) => current.filter((item) => item !== code));
  };

  const handleExport = async () => {
    if (selectedEntries.length === 0) {
      setError("Select at least one course before exporting.");
      return;
    }

    try {
      const sortedEntries = selectedEntries.slice().sort((a, b) => {
        const dateA = new Date(`${a.date}T${a.startTime}`);
        const dateB = new Date(`${b.date}T${b.startTime}`);
        return dateA.getTime() - dateB.getTime();
      });

      const response = await fetch(`${apiBaseUrl}/api/timetable/export`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          selectedEntries: sortedEntries,
          university: detectedUniversity,
        }),
      });

      if (!response.ok) {
        const data = await response.json();
        setError(data.error || "Could not generate PDF.");
        return;
      }

      const blob = await response.blob();
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = "my-exams-timetable.pdf";
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (err) {
      setError("PDF export failed.");
    }
  };

  const resetAll = () => {
    setEntries([]);
    setSelectedCodes([]);
    setSearch("");
    setError("");
    setWarnings([]);
  };

  return (
    <div className="min-h-screen bg-slate-50 py-10 px-4 text-slate-900">
      <div className="mx-auto w-full max-w-5xl rounded-3xl border border-slate-200 bg-white p-8 shadow-sm">
        <header className="mb-8 text-center">
          <h1 className="text-3xl font-semibold tracking-tight text-indigo-600">
            TimetableGen
          </h1>
          <p className="mt-2 mx-auto max-w-2xl text-slate-600">
            Upload your official examination timetable PDF, select your courses,
            and generate a clean personal timetable.
          </p>
        </header>

        {error && (
          <div className="mb-6 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            {error}
          </div>
        )}

        {warnings.length > 0 && (
          <div className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            {warnings.map((warning) => (
              <p key={warning}>{warning}</p>
            ))}
          </div>
        )}

        {entries.length === 0 ? (
          <div className="space-y-6">
            <section className="rounded-3xl border border-slate-200 bg-slate-50 p-8 text-center">
              <p className="text-lg font-medium text-slate-700">
                Upload Examination Timetable
              </p>
              <div className="mt-6 flex flex-col items-center justify-center gap-4">
                <label className="cursor-pointer rounded-3xl border border-dashed border-slate-300 bg-white px-6 py-8 text-slate-500 transition hover:border-slate-400 hover:text-slate-700">
                  <input
                    type="file"
                    accept=".pdf,.xls,.xlsx"
                    className="hidden"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) handleFile(file);
                    }}
                  />
                  <span>
                    {isProcessing
                      ? "Processing file…"
                      : "Choose a PDF or Excel file to upload"}
                  </span>
                </label>
                <p className="text-sm text-slate-500">
                  Supported format: PDF. File is processed only during this
                  session.
                </p>
              </div>
            </section>
          </div>
        ) : (
          <div className="space-y-8">
            <section className="rounded-3xl border border-slate-200 bg-slate-50 p-6">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-xl font-semibold">Select Your Courses</h2>
                  <p className="text-sm text-slate-600">
                    Search by course code or name, then choose the exams to
                    include in your timetable.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={resetAll}
                  title="Re-upload timetable"
                  aria-label="Re-upload timetable"
                  className="flex h-11 w-11 items-center justify-center rounded-2xl border border-slate-300 bg-white text-slate-700 transition hover:bg-slate-100"
                >
                  <span className="text-lg leading-none">↻</span>
                </button>
              </div>

              <div className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-center">
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search courses..."
                  className="w-full rounded-2xl border border-slate-300 bg-white px-4 py-3 text-sm shadow-sm outline-none transition focus:border-slate-400"
                />
                <div className="flex flex-col gap-2 rounded-2xl bg-slate-100 px-4 py-3 text-sm text-slate-600 sm:flex-row sm:items-center">
                  <span>
                    Selected: {selectedCodes.length} course
                    {selectedCodes.length === 1 ? "" : "s"}
                  </span>
                  {detectedUniversity ? (
                    <span className="rounded-2xl bg-white px-3 py-1 text-xs font-semibold text-slate-700 shadow-sm">
                      Detected: {detectedUniversity}
                    </span>
                  ) : null}
                </div>
              </div>

              <div className="mt-6 grid gap-3">
                {searchActive ? (
                  filteredEntries.length === 0 ? (
                    <p className="rounded-3xl border border-slate-200 bg-white p-6 text-center text-slate-500">
                      No matched courses found. Try a different search term.
                    </p>
                  ) : (
                    filteredEntries.map((entry) => {
                      const selected = selectedCodes.includes(entry.courseCode);
                      const isUmt =
                        detectedUniversity ===
                        "University of Mines and Technology";
                      return (
                        <div
                          key={`${entry.courseCode}-${entry.date}-${entry.startTime}`}
                          className={`flex w-full items-center justify-between rounded-3xl border px-4 py-4 text-left transition ${
                            selected
                              ? "border-indigo-500 bg-indigo-50"
                              : "border-slate-200 bg-white hover:border-slate-300"
                          }`}
                        >
                          <div>
                            <p className="font-semibold text-slate-900">
                              {entry.courseCode} — {entry.courseName}
                            </p>
                            <p className="mt-1 text-sm text-slate-600">
                              {formatDisplayDate(entry.date)} ·{" "}
                              {entry.startTime} – {entry.endTime}
                            </p>
                            {isUmt ? (
                              <p className="mt-1 text-sm text-slate-600">
                                Class: {entry.courseClass || "TBA"} · Room:{" "}
                                {entry.room || "TBA"}
                              </p>
                            ) : (
                              <p className="mt-1 text-sm text-slate-600">
                                Mode: {entry.mode || "TBA"}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              selected
                                ? removeCourse(entry.courseCode)
                                : addCourse(entry.courseCode)
                            }
                            className={`rounded-full px-4 py-2 text-sm font-semibold transition ${
                              selected
                                ? "border border-red-500 bg-white text-red-700 hover:bg-red-50"
                                : "bg-indigo-600 text-white hover:bg-indigo-700"
                            }`}
                          >
                            {selected ? "Remove" : "Add"}
                          </button>
                        </div>
                      );
                    })
                  )
                ) : null}
              </div>
            </section>

            <section className="rounded-3xl border border-slate-200 bg-slate-50 p-6">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <h2 className="text-xl font-semibold">
                    My Examination Timetable
                  </h2>
                  <p className="text-sm text-slate-600">
                    Only selected courses appear here, sorted by date and time.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleExport}
                  className="rounded-2xl bg-indigo-600 px-5 py-3 text-sm font-semibold text-white transition hover:bg-indigo-700"
                >
                  Download PDF
                </button>
              </div>

              {selectedEntries.length === 0 ? (
                <p className="mt-6 rounded-3xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-500">
                  Select one or more courses to preview your personal timetable.
                </p>
              ) : (
                <div className="mt-6 space-y-4">
                  {selectedEntries
                    .slice()
                    .sort((a, b) => {
                      const dateA = new Date(`${a.date}T${a.startTime}`);
                      const dateB = new Date(`${b.date}T${b.startTime}`);
                      return dateA.getTime() - dateB.getTime();
                    })
                    .map((entry) => (
                      <div
                        key={`${entry.courseCode}-${entry.date}-${entry.startTime}`}
                        className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm"
                      >
                        <p className="font-semibold text-slate-900">
                          {entry.courseCode} — {entry.courseName}
                        </p>
                        <p className="mt-2 text-sm text-slate-600">
                          {formatDisplayDate(entry.date)}
                        </p>
                        <p className="mt-1 text-sm text-slate-600">
                          {entry.startTime} – {entry.endTime}
                        </p>
                        {detectedUniversity ===
                        "University of Mines and Technology" ? (
                          <>
                            <p className="mt-1 text-sm text-slate-600">
                              Class: {entry.courseClass || "TBA"}
                            </p>
                            <p className="mt-1 text-sm text-slate-600">
                              Room: {entry.room || "TBA"}
                            </p>
                          </>
                        ) : (
                          <p className="mt-1 text-sm text-slate-600">
                            Mode: {entry.mode || "TBA"}
                          </p>
                        )}
                        <button
                          type="button"
                          onClick={() => removeCourse(entry.courseCode)}
                          className="mt-4 rounded-full border border-red-500 bg-white px-4 py-2 text-sm font-semibold text-red-700 transition hover:bg-red-50"
                        >
                          Remove
                        </button>
                      </div>
                    ))}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}

export default App;
