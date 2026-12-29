import express from 'express';
import multer from 'multer';
import { reviewTimetable } from '../services/reviewTimetable';
import { isValidDate } from '../services/parseHelpers';
import { parseTimetablePdf } from '../services/timetableParser';
import { parseTimetableExcel } from '../services/excelParser';
import { generateTimetablePdf } from '../services/pdfGenerator';
import { recordDownload } from '../services/metricsService';
import { TimetableEntry, TimetableUploadResponse } from '../types/timetable';

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 12 * 1024 * 1024, files: 1, fields: 0 } });

router.post('/upload', upload.single('timetable'), async (req, res) => {
  const file = req.file;
  if (!file?.size) {
    return res.status(400).json({ error: 'A non-empty PDF or Excel file is required.' });
  }

  const name = file.originalname.toLowerCase();
  const isPdf = name.endsWith('.pdf') || file.mimetype === 'application/pdf';
  const isExcel = /\.xlsx?$/.test(name) || [
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel',
  ].includes(file.mimetype);
  if (!isPdf && !isExcel) {
    return res.status(400).json({ error: 'Only PDF or Excel uploads are supported.' });
  }

  const warnings: string[] = [];
  const metadata = { provisional: /(?:^|[^a-z])provisional(?:[^a-z]|$)/i.test(name) };
  let entries: TimetableEntry[];
  try {
    if (isPdf) {
      entries = await parseTimetablePdf(file.buffer, warnings, metadata);
    } else {
      entries = parseTimetableExcel(file.buffer);
    }
  } catch {
    return res.status(422).json({ error: 'Cannot read this timetable. Check that the file opens and is not password-protected.' });
  }

  if (entries.length === 0) {
    warnings.push('No exams found. Check the column layout or use a PDF with selectable text.');
  }
  const response: TimetableUploadResponse = {
    entries: reviewTimetable(entries), warnings,
    ...(metadata.provisional && { provisional: true }),
  };
  res.json(response);
});

const clock = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

function isEntry(entry: TimetableEntry): boolean {
  return typeof entry?.courseCode === 'string' && !!entry.courseCode.trim() &&
    entry.courseCode.length <= 128 &&
    typeof entry.courseName === 'string' && entry.courseName.length <= 512 &&
    typeof entry.mode === 'string' && entry.mode.length <= 256 &&
    typeof entry.date === 'string' && isValidDate(entry.date) &&
    typeof entry.startTime === 'string' && clock.test(entry.startTime) &&
    (entry.endTime === undefined || (typeof entry.endTime === 'string' && clock.test(entry.endTime)));
}

router.post('/generate', (req, res) => {
  const { entries, selectedCodes } = (req.body ?? {}) as { entries: TimetableEntry[]; selectedCodes: string[] };
  if (!Array.isArray(entries) || !Array.isArray(selectedCodes) ||
      !entries.every(isEntry) || !selectedCodes.every(code => typeof code === 'string')) {
    return res.status(400).json({ error: 'Entries and selectedCodes are required.' });
  }

  const codes = new Set(selectedCodes);
  const selected = entries.filter(entry => codes.has(entry.courseCode));
  res.json({ selected });
});

router.post('/export', async (req, res, next) => {
  try {
    const { selectedEntries, timetableTitle, studentName = '' } = req.body ?? {};
    // Older clients send a student name instead of a complete title.
    const label = timetableTitle === undefined ? studentName : timetableTitle;
    if (typeof label !== 'string' || label.length > 60 || /[\u0000-\u001f\u007f\u2028\u2029]/.test(label)) {
      return res.status(400).json({ error: 'Use a single line of up to 60 characters for the timetable title.' });
    }
    if (!Array.isArray(selectedEntries) || selectedEntries.length === 0 ||
        !selectedEntries.every(isEntry)) {
      return res.status(400).json({ error: 'Selected timetable entries are required.' });
    }

    const text = label.trim().normalize();
    const title = timetableTitle === undefined && text ? `${text}’s exam timetable` : text;
    const pdfBuffer = await generateTimetablePdf(selectedEntries, title, req.body.provisional === true);

    if (process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY) {
      await recordDownload().catch(error => console.warn('Could not record download metric:', error));
    }

    const filename = title.replace(/[<>:"/\\|?*]/g, "-").replace(/(?:\.pdf)?[. ]*$/i, "") || "My exam timetable";
    res.attachment(filename + '.pdf');
    res.send(pdfBuffer);
  } catch (error) {
    next(error);
  }
});

export default router;
