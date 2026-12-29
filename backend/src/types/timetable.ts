export interface TimetableEntry {
  courseCode: string;
  courseName: string;
  date: string;
  startTime: string;
  endTime?: string;
  mode: string;
  rawText?: string;
  printedWeekday?: string;
  review?: {
    weekdayMismatch?: boolean;
    inconsistentYear?: boolean;
    unusualTime?: boolean;
    suggestedDate?: string;
    suggestedStart?: string;
  };
}

export interface TimetableUploadResponse {
  entries: TimetableEntry[];
  warnings: string[];
  provisional?: boolean;
}
