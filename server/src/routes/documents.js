import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Router } from 'express';
import multer from 'multer';
import { extractText, getDocumentProxy } from 'unpdf';
import { db } from '../db.js';

const uploadDir = fileURLToPath(new URL('../../storage/uploads/', import.meta.url));
mkdirSync(uploadDir, { recursive: true });

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

async function readPdfText(buffer) {
  const pdf = await getDocumentProxy(new Uint8Array(buffer));
  const { text } = await extractText(pdf, { mergePages: true });
  return text;
}

export const documentsRouter = Router();

documentsRouter.post('/clients/:clientId/documents', upload.single('file'), async (req, res) => {
  const client = db.prepare('SELECT id FROM clients WHERE id = ?').get(req.params.clientId);
  if (!client) return res.status(404).json({ error: 'Client not found.' });
  if (!req.file) return res.status(400).json({ error: 'Choose a file to upload.' });
  // Check the file's first bytes; the name and MIME type can be faked.
  if (req.file.buffer.subarray(0, 5).toString() !== '%PDF-') {
    return res.status(415).json({ error: 'Only PDF files are supported.' });
  }

  let text;
  try {
    text = await readPdfText(req.file.buffer);
  } catch (error) {
    console.error('Could not read PDF:', error.message);
    return res.status(422).json({ error: 'This PDF is damaged or password protected.' });
  }

  const storedName = `${randomUUID()}.pdf`;
  writeFileSync(`${uploadDir}${storedName}`, req.file.buffer);
  const sha256 = createHash('sha256').update(req.file.buffer).digest('hex');

  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO documents (client_id, original_name, stored_path, mime_type, sha256)
       VALUES (?, ?, ?, 'application/pdf', ?)`,
    )
    .run(client.id, req.file.originalname, storedName, sha256);

  res.status(201).json({ id: Number(lastInsertRowid), text });
});
