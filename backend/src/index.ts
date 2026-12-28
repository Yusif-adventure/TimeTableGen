import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import express from 'express';
import cors from 'cors';
import multer from 'multer';
import timetableRouter from './routes/timetable';
import metricsRouter from './routes/metrics';

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const app = express();
const port = process.env.PORT ? Number(process.env.PORT) : 4000;
const frontendOrigin = process.env.FRONTEND_ORIGIN?.trim().replace(/\/+$/, '');
const productionHost = 'time-table-gen-omega.vercel.app';
const productionFrontend = 'https://time-table-gen-m1kf.vercel.app';
app.use(cors<express.Request>((req, callback) => {
  const defaultOrigin = req.hostname === productionHost
    ? productionFrontend
    : process.env.NODE_ENV === 'production' ? undefined : 'http://localhost:5173';
  const allowed = frontendOrigin || defaultOrigin;
  callback(null, { origin: allowed ? [allowed] : false });
}));
app.use(express.json({ limit: '2mb' }));
app.use('/api/timetable', timetableRouter);
app.use('/api/metrics', metricsRouter);

const health = (_req: express.Request, res: express.Response) => {
  res.json({ status: 'ok', service: 'TimetableGen API' });
};
app.get('/api/health', health);
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Unknown API endpoint.' });
});

const frontendDist = path.join(__dirname, '../../frontend/dist');
if (fs.existsSync(path.join(frontendDist, 'index.html'))) {
  app.use(express.static(frontendDist));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(frontendDist, 'index.html'));
  });
} else {
  app.get('/', async (req, res) => {
    if (req.hostname !== productionHost) return health(req, res);

    // Vercel can route / to Express before applying the static rewrites.
    // Read the fixed HTML path directly because the frontend root redirects here.
    try {
      const page = await fetch(productionFrontend + '/index.html', {
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      });
      if (!page.ok || !page.headers.get('content-type')?.startsWith('text/html')) {
        throw new Error(`Unexpected frontend response (${page.status})`);
      }
      const html = await page.text();
      res.set('Cache-Control', 'no-cache').type('html').send(html);
    } catch (error) {
      console.error('Could not load the timetable homepage', error);
      res.status(502).type('text').send('TimetableGen is temporarily unavailable. Please try again.');
    }
  });
}

app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if (err instanceof multer.MulterError) {
    const tooLarge = err.code === 'LIMIT_FILE_SIZE';
    res.status(tooLarge ? 413 : 400).json({
      error: tooLarge ? 'The file exceeds the 12 MB upload limit.' : 'Upload one timetable file at a time.',
    });
    return;
  }
  const status = (err as { status?: number })?.status;
  if (status && status >= 400 && status < 500) {
    res.status(status).json({ error: status === 413 ? 'Request too large.' : 'Invalid request.' });
    return;
  }
  console.error(err);
  res.status(500).json({ error: 'Internal server error.' });
});

if (require.main === module) {
  app.listen(port, process.env.HOST || '0.0.0.0', () => {
    console.log(`Backend listening on http://localhost:${port}`);
  });
}

export default app;
