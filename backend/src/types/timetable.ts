export interface TimetableEntry {
  courseCode: string;
  courseName: string;
  date: string;
  startTime: string;
  endTime?: string;
  mode: string;
  rawText?: string;
}

export interface TimetableUploadResponse {
  entries: TimetableEntry[];
  warnings: string[];
}
