import express from 'express';
import multer from 'multer';
import { db } from './db.js';
import { STATES } from './gst/states.js';
import { dashboardRouter } from './routes/dashboard.js';
import { documentsRouter } from './routes/documents.js';
import { exportsRouter } from './routes/exports.js';
import { extractionRouter } from './routes/extraction.js';
import { inboxRouter } from './routes/inbox.js';
import { reviewRouter } from './routes/review.js';
import { seedSampleClients } from './seed.js';

const app = express();
const PORT = process.env.PORT || 4000;

seedSampleClients();

app.get('/api/health', (req, res) => {
  db.prepare('SELECT 1').get();
  res.json({ status: 'ok', database: 'ok', uptimeSeconds: Math.round(process.uptime()) });
});

app.get('/api/clients', (req, res) => {
  res.json(db.prepare('SELECT id, name, gstin FROM clients ORDER BY name').all());
});

// State codes and names, for the place of supply list on the review screen.
app.get('/api/states', (req, res) => {
  res.json(STATES);
});

app.use('/api', documentsRouter);
app.use('/api', extractionRouter);
app.use('/api', inboxRouter);
app.use('/api', reviewRouter);
app.use('/api', exportsRouter);
app.use('/api', dashboardRouter);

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

app.listen(PORT, () => {
  console.log(`API listening on http://localhost:${PORT}`);
});
