import { createHash, randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { db, uploadDir } from '../db.js';
import { openPdf } from './documentText.js';

export const MAX_FILE_BYTES = 10 * 1024 * 1024;

// The file's first bytes decide its type; the name and the browser's MIME type can be wrong or faked.
const FILE_TYPES = [
  { mimeType: 'application/pdf', extension: 'pdf', signature: Buffer.from('%PDF-') },
  { mimeType: 'image/jpeg', extension: 'jpg', signature: Buffer.from([0xff, 0xd8, 0xff]) },
  { mimeType: 'image/png', extension: 'png', signature: Buffer.from([0x89, 0x50, 0x4e, 0x47]) },
];

const detectType = (buffer) =>
  FILE_TYPES.find(({ signature }) => buffer.subarray(0, signature.length).equals(signature));

/** A file that cannot be accepted. The message is written for the person who supplied the file. */
export class UploadError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/**
 * Checks a file and adds it to a client's inbox with the status "uploaded".
 * Used by the upload route, the watched folder and the sample data loader.
 * @param {{ clientId: number, name: string, buffer: Buffer, userId: number | null }} file
 * @returns {Promise<{ id: number, name: string, status: 'uploaded' }>}
 * @throws {UploadError}
 */
export async function ingestFile({ clientId, name, buffer, userId }) {
  if (buffer.length === 0) throw new UploadError(400, 'The file is empty.');
  if (buffer.length > MAX_FILE_BYTES) throw new UploadError(413, 'The file is larger than 10 MB.');

  const type = detectType(buffer);
  if (!type) throw new UploadError(415, 'Only PDF, JPEG and PNG files are supported.');

  try {
    if (type.mimeType === 'application/pdf') await openPdf(buffer);
    else await sharp(buffer).metadata();
  } catch (error) {
    console.error(`Rejected unreadable file "${name}": ${error.message}`);
    throw new UploadError(
      422,
      type.mimeType === 'application/pdf'
        ? 'This PDF is damaged or password protected.'
        : 'This image is damaged and cannot be opened.',
    );
  }

  const sha256 = createHash('sha256').update(buffer).digest('hex');
  const existing = db
    .prepare('SELECT original_name FROM documents WHERE client_id = ? AND sha256 = ?')
    .pluck()
    .get(clientId, sha256);
  if (existing) throw new UploadError(409, `This file is already in the client's inbox as ${existing}.`);

  // The stored name is random, so nothing from the original file name reaches the file system.
  const storedName = `${randomUUID()}.${type.extension}`;
  await writeFile(join(uploadDir, storedName), buffer);

  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO documents (client_id, original_name, stored_path, mime_type, sha256, uploaded_by)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(clientId, name.slice(0, 200), storedName, type.mimeType, sha256, userId);

  return { id: Number(lastInsertRowid), name, status: 'uploaded' };
}
