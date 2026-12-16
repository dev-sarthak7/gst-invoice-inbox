import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Router } from 'express';
import { db, uploadDir } from '../db.js';
import { readDocumentText } from '../extraction/documentText.js';
import { extractFields } from '../extraction/fields.js';
import { saveInvoice } from '../extraction/save.js';
import { validateDocument } from '../validation/run.js';

export const extractionRouter = Router();

extractionRouter.post('/documents/:id/extract', async (req, res) => {
  const document = db.prepare('SELECT * FROM documents WHERE id = ?').get(req.params.id);
  if (!document) return res.status(404).json({ error: 'Document not found.' });
  // Once fields exist a reviewer may have corrected them, and extracting again would discard that.
  if (!['uploaded', 'failed'].includes(document.status)) {
    return res.status(409).json({ error: 'The fields of this document have already been extracted.' });
  }
  if (!process.env.GEMINI_API_KEY) {
    return res.status(503).json({ error: 'Set GEMINI_API_KEY in server/.env and restart.' });
  }

  const fail = (status, message, error) => {
    console.error(`Extraction failed for document ${document.id}: ${error.message}`);
    db.prepare("UPDATE documents SET status = 'failed', error_message = ? WHERE id = ?").run(message, document.id);
    res.status(status).json({ error: message });
  };

  let read;
  try {
    const file = await readFile(join(uploadDir, document.stored_path));
    read = await readDocumentText(file, document.mime_type);
  } catch (error) {
    return fail(422, 'Could not read this document. Upload a clearer scan or the original PDF.', error);
  }
  if (!read.text) {
    return fail(422, 'No text was found in this document. Upload a clearer scan or the original PDF.', new Error('empty text'));
  }

  let fields;
  try {
    fields = await extractFields(read.text, read.source);
  } catch (error) {
    // 429 and 503 from the model service mean it is rate limited or overloaded, even after retries.
    const busy = error.status === 429 || error.status === 503;
    const message = busy
      ? 'The AI service is busy and did not answer. Wait a minute and extract this document again.'
      : 'Could not extract the fields. Check the server log and try again.';
    return fail(busy ? 503 : 502, message, error);
  }

  saveInvoice(document, fields, read);
  const checks = validateDocument(document.id);
  res.json({ documentId: document.id, status: checks.length > 0 ? 'needs_review' : 'extracted', fields, checks });
});
