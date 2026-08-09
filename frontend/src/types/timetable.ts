export interface TimetableEntry {
  courseCode: string;
  courseName: string;
  date: string;
  startTime: string;
  endTime: string;
  courseClass?: string;
  room?: string;
  mode?: string;
  rawText?: string;
}
