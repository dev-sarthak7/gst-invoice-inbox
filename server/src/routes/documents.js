import { Router } from 'express';
import multer from 'multer';
import { checkAccessParams } from '../auth/access.js';
import { db } from '../db.js';
import { MAX_FILE_BYTES, UploadError, ingestFile } from '../extraction/ingest.js';
import { wakeQueue } from '../extraction/queue.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_FILE_BYTES, files: 1 } });

export const documentsRouter = checkAccessParams(Router());

// Adds one file to the client's inbox. Reading it happens in the background.
documentsRouter.post('/clients/:clientId/documents', upload.single('file'), async (req, res, next) => {
  if (!req.file) return res.status(400).json({ error: 'Choose a file to upload.' });
  try {
    const document = await ingestFile({
      clientId: req.client.id,
      name: req.file.originalname,
      buffer: req.file.buffer,
      userId: req.user.id,
    });
    wakeQueue();
    res.status(201).json(document);
  } catch (error) {
    if (error instanceof UploadError) return res.status(error.status).json({ error: error.message });
    next(error);
  }
});

// Puts a document that could not be read back in the queue.
documentsRouter.post('/documents/:documentId/extract', (req, res) => {
  // Once fields exist a reviewer may have corrected them, and reading again would discard that.
  if (!['uploaded', 'failed'].includes(req.document.status)) {
    return res.status(409).json({ error: 'The fields of this document have already been extracted.' });
  }
  db.prepare("UPDATE documents SET status = 'uploaded', error_message = NULL WHERE id = ?").run(req.document.id);
  wakeQueue();
  res.status(202).json({ id: req.document.id, status: 'uploaded' });
});

// Puts every document of the client that could not be read back in the queue, for use after an outage.
documentsRouter.post('/clients/:clientId/documents/retry-failed', (req, res) => {
  const { changes } = db
    .prepare("UPDATE documents SET status = 'uploaded', error_message = NULL WHERE client_id = ? AND status = 'failed'")
    .run(req.client.id);
  wakeQueue();
  res.status(202).json({ queued: changes });
});
