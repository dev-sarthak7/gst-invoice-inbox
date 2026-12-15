import { readFileSync } from 'node:fs';
import { Router } from 'express';
import { db } from '../db.js';
import { extractFields } from '../extraction/fields.js';
import { readPdfText } from '../extraction/pdfText.js';
import { saveInvoice } from '../extraction/save.js';

const uploadDir = new URL('../../storage/uploads/', import.meta.url);

export const extractionRouter = Router();

extractionRouter.post('/documents/:id/extract', async (req, res) => {
  const document = db.prepare('SELECT * FROM documents WHERE id = ?').get(req.params.id);
  if (!document) return res.status(404).json({ error: 'Document not found.' });
  // Later statuses may hold human edits, which extraction must not overwrite.
  if (!['uploaded', 'failed', 'extracted'].includes(document.status)) {
    return res.status(409).json({ error: 'This document has already been reviewed.' });
  }
  if (!process.env.GEMINI_API_KEY) {
    return res.status(503).json({ error: 'Set GEMINI_API_KEY in server/.env and restart.' });
  }

  try {
    const text = await readPdfText(readFileSync(new URL(document.stored_path, uploadDir)));
    const fields = await extractFields(text);
    saveInvoice(document, fields);
    res.json({ documentId: document.id, fields });
  } catch (error) {
    console.error(`Extraction failed for document ${document.id}:`, error.message);
    const message = 'Could not extract the fields. Check the server log and try again.';
    db.prepare("UPDATE documents SET status = 'failed', error_message = ? WHERE id = ?").run(message, document.id);
    res.status(502).json({ error: message });
  }
});
