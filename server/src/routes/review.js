import { createReadStream } from 'node:fs';
import { join } from 'node:path';
import { Router } from 'express';
import { checkAccessParams } from '../auth/access.js';
import { getHistory } from '../audit.js';
import { uploadDir } from '../db.js';
import { getInvoiceByDocument } from '../invoices.js';
import { ConflictError, editSchema, saveEdit } from '../review/edit.js';
import { changeStatus } from '../review/status.js';

export const reviewRouter = checkAccessParams(Router());

function sendConflict(error, res, next) {
  if (error instanceof ConflictError) return res.status(409).json({ error: error.message });
  next(error);
}

// The uploaded file itself, for showing beside the extracted fields.
reviewRouter.get('/documents/:documentId/file', (req, res) => {
  const { mime_type: mimeType, stored_path: storedPath, original_name: name } = req.document;
  res.set({
    'Content-Type': mimeType,
    'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(name)}`,
    // Uploads are untrusted: the browser must show the file as the checked type and never guess another.
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, max-age=3600',
  });
  createReadStream(join(uploadDir, storedPath))
    .on('error', () => res.status(404).end())
    .pipe(res);
});

reviewRouter.get('/documents/:documentId/history', (req, res) => {
  res.json(getHistory(req.document.id));
});

reviewRouter.patch('/documents/:documentId/invoice', (req, res, next) => {
  if (!getInvoiceByDocument(req.document.id)) {
    return res.status(409).json({ error: 'Extract the fields of this document before editing them.' });
  }
  const edit = editSchema.safeParse(req.body);
  if (!edit.success) {
    const issue = edit.error.issues[0];
    return res.status(400).json({ error: `${issue.path.join('.')}: ${issue.message}` });
  }
  try {
    saveEdit(req.document.id, edit.data, req.user.id);
    res.json(getInvoiceByDocument(req.document.id));
  } catch (error) {
    sendConflict(error, res, next);
  }
});

for (const action of ['approve', 'reject', 'reopen']) {
  reviewRouter.post(`/documents/:documentId/${action}`, (req, res, next) => {
    try {
      const status = changeStatus(req.document.id, action, req.user.id, {
        acceptFailedChecks: req.body?.acceptFailedChecks === true,
      });
      res.json({ status });
    } catch (error) {
      sendConflict(error, res, next);
    }
  });
}
