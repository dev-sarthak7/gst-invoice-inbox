import { createHash, randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import sharp from 'sharp';
import { db, uploadDir } from '../db.js';
import { openPdf } from '../extraction/documentText.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

// The file's first bytes decide its type; the name and the browser's MIME type can be wrong or faked.
const FILE_TYPES = [
  { mimeType: 'application/pdf', extension: 'pdf', signature: Buffer.from('%PDF-') },
  { mimeType: 'image/jpeg', extension: 'jpg', signature: Buffer.from([0xff, 0xd8, 0xff]) },
  { mimeType: 'image/png', extension: 'png', signature: Buffer.from([0x89, 0x50, 0x4e, 0x47]) },
];

const detectType = (buffer) =>
  FILE_TYPES.find(({ signature }) => buffer.subarray(0, signature.length).equals(signature));

export const documentsRouter = Router();

documentsRouter.post('/clients/:clientId/documents', upload.single('file'), async (req, res) => {
  const client = db.prepare('SELECT id FROM clients WHERE id = ?').get(req.params.clientId);
  if (!client) return res.status(404).json({ error: 'Client not found.' });
  if (!req.file) return res.status(400).json({ error: 'Choose a file to upload.' });

  const { buffer, originalname } = req.file;
  const type = detectType(buffer);
  if (!type) return res.status(415).json({ error: 'Only PDF, JPEG and PNG files are supported.' });

  try {
    if (type.mimeType === 'application/pdf') await openPdf(buffer);
    else await sharp(buffer).metadata();
  } catch (error) {
    console.error(`Rejected unreadable upload "${originalname}": ${error.message}`);
    const message =
      type.mimeType === 'application/pdf'
        ? 'This PDF is damaged or password protected.'
        : 'This image is damaged and cannot be opened.';
    return res.status(422).json({ error: message });
  }

  const sha256 = createHash('sha256').update(buffer).digest('hex');
  const existing = db
    .prepare('SELECT original_name AS name FROM documents WHERE client_id = ? AND sha256 = ?')
    .get(client.id, sha256);
  if (existing) {
    return res.status(409).json({ error: `This file is already in the client's inbox as ${existing.name}.` });
  }

  const storedName = `${randomUUID()}.${type.extension}`;
  await writeFile(join(uploadDir, storedName), buffer);

  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO documents (client_id, original_name, stored_path, mime_type, sha256)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .run(client.id, originalname, storedName, type.mimeType, sha256);

  res.status(201).json({ id: Number(lastInsertRowid), name: originalname, status: 'uploaded' });
});
