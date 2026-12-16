import { db } from '../db.js';
import { validateInvoice } from '../gst/validate.js';
import { getInvoiceByDocument } from '../invoices.js';

// Spaces and letter case differ between copies of the same invoice, especially after OCR.
const NORMALISED_NUMBER = "upper(replace(i.invoice_number, ' ', ''))";

// The earliest other document of this client and financial year with the same supplier and number.
function findEarlierCopy(document, invoice) {
  if (!invoice.financialYearId || !invoice.supplierGstin || !invoice.invoiceNumber) return null;
  return (
    db
      .prepare(
        `SELECT d.original_name AS documentName, date(d.uploaded_at) AS uploadedAt
         FROM invoices i JOIN documents d ON d.id = i.document_id
         WHERE i.financial_year_id = ? AND i.supplier_gstin = ?
           AND ${NORMALISED_NUMBER} = upper(replace(?, ' ', ''))
           AND d.client_id = ? AND d.id < ?
         ORDER BY d.id LIMIT 1`,
      )
      .get(invoice.financialYearId, invoice.supplierGstin, invoice.invoiceNumber, document.client_id, document.id) ??
    null
  );
}

/**
 * Runs every rule on a document's invoice, replaces its stored results and
 * moves the document to "needs_review" if any rule failed, or back to "extracted" if none did.
 * @returns {object[]} The failed checks.
 */
export const validateDocument = db.transaction((documentId) => {
  const document = db.prepare('SELECT * FROM documents WHERE id = ?').get(documentId);
  const { invoice, lines } = getInvoiceByDocument(documentId);
  const client = db.prepare('SELECT name, gstin FROM clients WHERE id = ?').get(document.client_id);

  const checks = validateInvoice({
    invoice,
    lines,
    client,
    document: { ocrConfidence: document.ocr_confidence },
    duplicateOf: findEarlierCopy(document, invoice),
    today: new Date().toISOString().slice(0, 10),
  });

  db.prepare('DELETE FROM validation_results WHERE invoice_id = ?').run(invoice.id);
  const insert = db.prepare(
    'INSERT INTO validation_results (invoice_id, rule_code, field, message) VALUES (?, ?, ?, ?)',
  );
  for (const check of checks) insert.run(invoice.id, check.ruleCode, check.field, check.message);

  db.prepare('UPDATE documents SET status = ? WHERE id = ?').run(
    checks.length > 0 ? 'needs_review' : 'extracted',
    documentId,
  );
  return checks;
});
