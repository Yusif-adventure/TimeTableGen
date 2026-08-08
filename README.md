# TimetableGen

This workspace contains an MVP for a personal exam timetable generator.

## Architecture

- `backend/`: Express + TypeScript API that accepts PDF uploads, extracts timetable entries, filters selected courses, and generates a PDF export.
- `frontend/`: React + TypeScript + Tailwind UI for upload, course selection, timetable preview, and PDF export.

## Features

- Upload PDF timetable
- Extract structured exam entries
- Search/select courses
- Generate a personal timetable
- Export personal timetable as PDF
- No permanent storage or database

## Notes

- Clash detection is intentionally omitted for the MVP.
- Uploaded files are processed in memory and not persisted.

## Getting started

1. Install dependencies:
   - `npm install`
2. Start the backend:
   - `npm --workspace backend run dev`
3. Start the frontend:
   - `npm --workspace frontend run dev`

## API Endpoints

- `POST /api/timetable/upload` - upload a PDF and extract timetable entries
- `POST /api/timetable/generate` - build a personal timetable from selected course codes
- `POST /api/timetable/export` - generate PDF from selected timetable entries
