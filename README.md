# TimetableGen

[Open TimetableGen](https://time-table-gen-omega.vercel.app/) · [API health](https://time-table-gen-omega.vercel.app/api/health)

Upload an exam timetable, search by course code or title, and download a personal PDF in chronological order. The React interface uses an Express API. Both workspaces use TypeScript.

## Run locally

Use Node.js 24 and npm 11. Run these commands from the repository root.

```sh
npm ci
npm run dev
```

Open http://localhost:5173. Vite proxies requests under `/api` to the backend at http://localhost:4000. No environment file is needed for the default setup.

## Test and deploy

```sh
npm test
npm start
```

`npm test` builds both workspaces and runs the Node integration tests on a temporary loopback port. For a deployment that runs tests separately, use `npm run build` as the build command and `npm start` as the start command. Install development dependencies for the build. The server uses `PORT` (default 4000) and `HOST` (default 0.0.0.0). Set `HOST=127.0.0.1` for local access only.

After a full local build, Express serves `frontend/dist` at `/`. In production, visitors use `https://time-table-gen-omega.vercel.app/` for both the app and its API. The frontend project redirects its old homepage to this address. Keep both Vercel projects deployed. The Omega project reads `/index.html` from the frontend and serves its assets through Vercel rewrites. Keep the frontend redirect limited to `/` so that `/index.html` remains directly accessible. Use `GET /api/health` for status checks.

For separate frontend and backend projects, set `VITE_API_BASE_URL` to the HTTPS backend origin before building the frontend. Set `FRONTEND_ORIGIN` on the backend to the frontend origin. Omit trailing slashes and `/api`. Never put a service key in the frontend environment.

## Files and privacy

- The server processes files in memory and does not save uploaded files. The application limit is 12 MB. A hosting provider may impose a lower limit.
- PDF import expects selectable text with a course code, date and time range per exam. Scanned images require OCR before upload.
- Excel import supports XLS and XLSX, including standard column headings, separate start and end times, and merged University of Ghana sheets.
- Check the preview against the official timetable before relying on the export. Ambiguous numeric dates use day/month/year. Clash detection is outside the current scope.
- Optional Supabase metrics require `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` on the backend and a `downloads` table with `file_type` and an automatically populated `created_at`. Each export records the file type, without course information. Without these settings, exports work and the metrics endpoint returns 503.

## API

| Endpoint | Input or response |
| --- | --- |
| `POST /api/timetable/upload` | Multipart field `timetable`, returns entries and warnings |
| `POST /api/timetable/generate` | JSON with `entries` and `selectedCodes`, returns matching exams |
| `POST /api/timetable/export` | JSON with `selectedEntries`, returns a PDF attachment |
| `GET /api/metrics` | Download totals and UTC calendar counts when configured |
| `GET /api/health` | API status |
