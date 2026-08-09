import express from 'express';
import multer from 'multer';
import { parseTimetableText } from '../services/timetableParser';
import { parseTimetableExcel, detectUniversityFromExcel } from '../services/excelParser';
import { generateTimetablePdf } from '../services/pdfGenerator';
import { detectUniversityFromText, parseUmtTimetableText } from '../services/universityParser';
import { incrementExportCount } from '../services/metricsService';
import { TimetableEntry, TimetableUploadResponse } from '../types/timetable';

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 12 * 1024 * 1024 } });

router.post('/upload', upload.single('timetable'), async (req, res, next) => {
  try {
    const file = req.file;
    if (!file) {
      return res.status(400).json({ error: 'A PDF or Excel file is required.' });
    }

    const filename = file.originalname.toLowerCase();
    const isPdf = file.mimetype === 'application/pdf' || filename.endsWith('.pdf');
    const isExcel = file.mimetype === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' || file.mimetype === 'application/vnd.ms-excel' || filename.endsWith('.xlsx') || filename.endsWith('.xls');

    if (!isPdf && !isExcel) {
      return res.status(400).json({ error: 'Only PDF or Excel uploads are supported.' });
    }

    let entries: TimetableEntry[] = [];

    let university: string | null = null;

    if (isPdf) {
      const pdfParse = await import('pdf-parse');
      const data = await pdfParse.default(file.buffer);
      university = detectUniversityFromText(data.text);

      if (university === 'University of Mines and Technology') {
        entries = parseUmtTimetableText(data.text);
      }

      if (entries.length === 0) {
        entries = parseTimetableText(data.text);
      }

      if (entries.length === 0) {
        const umtEntries = parseUmtTimetableText(data.text);
        if (umtEntries.length > 0) {
          entries = umtEntries;
          university = university || 'University of Mines and Technology';
        }
      }
    } else {
      university = detectUniversityFromExcel(file.buffer);
      entries = parseTimetableExcel(file.buffer);
    }

    const warnings: string[] = [];
    if (entries.length === 0) {
      warnings.push('No timetable entries could be extracted from this file. Check the file contents and column layout.');
    }

    const response: TimetableUploadResponse = { entries, warnings, university };
    res.json(response);
  } catch (error) {
    next(error);
  }
});

router.post('/generate', (req, res) => {
  const { entries, selectedCodes } = req.body as { entries: TimetableEntry[]; selectedCodes: string[] };
  if (!Array.isArray(entries) || !Array.isArray(selectedCodes)) {
    return res.status(400).json({ error: 'Entries and selectedCodes are required.' });
  }

  const selected = entries.filter((entry) => selectedCodes.includes(entry.courseCode));
  res.json({ selected });
});

router.post('/export', async (req, res) => {
  const { selectedEntries, university } = req.body as { selectedEntries: TimetableEntry[]; university?: string | null };
  if (!Array.isArray(selectedEntries) || selectedEntries.length === 0) {
    return res.status(400).json({ error: 'Selected timetable entries are required.' });
  }

  const sortedEntries = selectedEntries.slice().sort((a, b) => {
    const dateA = new Date(`${a.date}T${a.startTime}`);
    const dateB = new Date(`${b.date}T${b.startTime}`);
    return dateA.getTime() - dateB.getTime();
  });

  const pdfBuffer = await generateTimetablePdf(sortedEntries, university);
  await incrementExportCount();

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'attachment; filename="my-exams-timetable.pdf"');
  res.send(pdfBuffer);
});

export default router;
