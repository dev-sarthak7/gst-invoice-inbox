import { Router } from 'express';
import { db } from '../db.js';
import { getInvoiceByDocument } from '../invoices.js';

export const inboxRouter = Router();

inboxRouter.get('/clients/:clientId/documents', (req, res) => {
  const rows = db
    .prepare(
      `SELECT d.id, d.original_name AS name, d.status, d.error_message AS error,
              d.uploaded_at AS uploadedAt, i.invoice_number AS invoiceNumber, i.invoice_date AS invoiceDate,
              i.supplier_name AS supplier, i.total_paise AS totalPaise,
              (SELECT count(*) FROM validation_results v WHERE v.invoice_id = i.id) AS failedChecks
       FROM documents d LEFT JOIN invoices i ON i.document_id = d.id
       WHERE d.client_id = ? ORDER BY d.id DESC`,
    )
    .all(req.params.clientId);
  res.json(rows);
});

inboxRouter.get('/documents/:id', (req, res) => {
  const document = db
    .prepare(
      `SELECT id, client_id AS clientId, original_name AS name, status, error_message AS error,
              mime_type AS mimeType, text_source AS textSource, ocr_confidence AS ocrConfidence
       FROM documents WHERE id = ?`,
    )
    .get(req.params.id);
  if (!document) return res.status(404).json({ error: 'Document not found.' });

  const extracted = getInvoiceByDocument(document.id) ?? { invoice: null, lines: [], checks: [] };
  res.json({ ...document, ...extracted });
});
