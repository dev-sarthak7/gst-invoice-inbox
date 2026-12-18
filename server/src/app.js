import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import express from 'express';
import multer from 'multer';
import { requireLogin } from './auth/access.js';
import { db } from './db.js';
import { MODEL_LABEL, configurationProblem } from './extraction/fields.js';
import { queueStatus } from './extraction/queue.js';
import { STATES } from './gst/states.js';
import { adminRouter } from './routes/admin.js';
import { authRouter } from './routes/auth.js';
import { dashboardRouter } from './routes/dashboard.js';
import { documentsRouter } from './routes/documents.js';
import { exportsRouter } from './routes/exports.js';
import { inboxRouter } from './routes/inbox.js';
import { reviewRouter } from './routes/review.js';

// The built web app, present after "npm run build" in client/. In development Vite serves it instead.
const webAppDir = fileURLToPath(new URL('../../client/dist', import.meta.url));

export function createApp() {
  const app = express();
  app.disable('x-powered-by');

  app.use((req, res, next) => {
    res.set({
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'SAMEORIGIN',
      'Referrer-Policy': 'same-origin',
      // Scripts and styles only from this server; uploaded documents are shown as images or in a frame.
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; frame-src 'self'; object-src 'none'; base-uri 'none'",
    });
    next();
  });

  // One line per API request. Paths hold only numeric ids, so nothing private is logged.
  app.use('/api', (req, res, next) => {
    const started = Date.now();
    res.on('finish', () => {
      if (req.path !== '/health') {
        console.log(`${req.method} ${req.originalUrl.split('?')[0]} ${res.statusCode} ${Date.now() - started}ms`);
      }
    });
    next();
  });

  // Open to monitoring tools: says whether the server can do its work, and nothing about clients.
  app.get('/api/health', (req, res) => {
    db.prepare('SELECT 1').get();
    res.json({
      status: 'ok',
      database: 'ok',
      extraction: configurationProblem() ?? MODEL_LABEL,
      queue: queueStatus(),
      uptimeSeconds: Math.round(process.uptime()),
    });
  });

  app.use('/api', express.json({ limit: '200kb' }));
  app.use('/api', authRouter);

  // Everything below needs a signed-in user.
  app.use('/api', requireLogin);

  // State codes and names, for the place of supply list on the review screen.
  app.get('/api/states', (req, res) => {
    res.json(STATES);
  });

  app.use('/api', adminRouter);
  app.use('/api', documentsRouter);
  app.use('/api', inboxRouter);
  app.use('/api', reviewRouter);
  app.use('/api', exportsRouter);
  app.use('/api', dashboardRouter);

  app.use('/api', (req, res) => {
    res.status(404).json({ error: 'Not found.' });
  });

  if (existsSync(webAppDir)) app.use(express.static(webAppDir));

  app.use((error, req, res, next) => {
    if (error instanceof multer.MulterError) {
      const tooLarge = error.code === 'LIMIT_FILE_SIZE';
      return res
        .status(tooLarge ? 413 : 400)
        .json({ error: tooLarge ? 'The file is larger than 10 MB.' : 'The upload was not valid.' });
    }
    if (error.type === 'entity.parse.failed') return res.status(400).json({ error: 'The request was not valid JSON.' });
    console.error(error);
    res.status(500).json({ error: 'Something went wrong on the server.' });
  });

  return app;
}
