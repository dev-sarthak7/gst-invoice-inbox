import { Router } from 'express';
import { checkAccessParams } from '../auth/access.js';
import { db } from '../db.js';
import { getInvoiceByDocument } from '../invoices.js';

export const inboxRouter = checkAccessParams(Router());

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
    .all(req.client.id);
  res.json(rows);
});

inboxRouter.get('/documents/:documentId', (req, res) => {
  const { id, client_id: clientId, original_name: name, status, error_message: error } = req.document;
  const extracted = getInvoiceByDocument(id) ?? { invoice: null, lines: [], checks: [] };
  res.json({
    id,
    clientId,
    name,
    status,
    error,
    mimeType: req.document.mime_type,
    textSource: req.document.text_source,
    ocrConfidence: req.document.ocr_confidence,
    ...extracted,
  });
});
