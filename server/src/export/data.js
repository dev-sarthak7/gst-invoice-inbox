import { db } from '../db.js';

const INVOICE_COLUMNS = `
  d.id AS documentId, d.original_name AS documentName, d.status,
  i.supplier_name AS supplierName, i.supplier_gstin AS supplierGstin, i.buyer_gstin AS buyerGstin,
  i.invoice_number AS invoiceNumber, i.invoice_date AS invoiceDate, i.place_of_supply AS placeOfSupply,
  i.taxable_paise AS taxablePaise, coalesce(i.cgst_paise, 0) AS cgstPaise,
  coalesce(i.sgst_paise, 0) AS sgstPaise, coalesce(i.igst_paise, 0) AS igstPaise,
  i.total_paise AS totalPaise`;

// The ledger must balance, so round off is whatever separates the total from value plus tax.
// This also covers invoices that round the total without printing a round-off line.
const withRoundOff = (invoice) => ({
  ...invoice,
  roundOffPaise:
    invoice.totalPaise - invoice.taxablePaise - invoice.cgstPaise - invoice.sgstPaise - invoice.igstPaise,
});

/** The invoices in one export batch, oldest invoice first. */
export function getExportInvoices(exportId) {
  return db
    .prepare(
      `SELECT ${INVOICE_COLUMNS} FROM documents d JOIN invoices i ON i.document_id = d.id
       WHERE d.export_id = ? ORDER BY i.invoice_date, i.id`,
    )
    .all(exportId)
    .map(withRoundOff);
}

/** A client's approved and exported invoices dated in one month (YYYY-MM). */
export function getMonthInvoices(clientId, month) {
  return db
    .prepare(
      `SELECT ${INVOICE_COLUMNS} FROM documents d JOIN invoices i ON i.document_id = d.id
       WHERE d.client_id = ? AND d.status IN ('approved', 'exported') AND substr(i.invoice_date, 1, 7) = ?
       ORDER BY i.invoice_date, i.id`,
    )
    .all(clientId, month)
    .map(withRoundOff);
}

/** Months (YYYY-MM, newest first) in which the client has approved or exported invoices. */
export function getRegisterMonths(clientId) {
  return db
    .prepare(
      `SELECT DISTINCT substr(i.invoice_date, 1, 7) AS month
       FROM documents d JOIN invoices i ON i.document_id = d.id
       WHERE d.client_id = ? AND d.status IN ('approved', 'exported') ORDER BY month DESC`,
    )
    .all(clientId)
    .map((row) => row.month);
}

/**
 * Puts every approved invoice of a client into a new export batch and marks it exported.
 * @returns {number | null} The batch id, or null if nothing was waiting.
 */
export const createExport = db.transaction((clientId, userId) => {
  const waiting = db
    .prepare("SELECT id FROM documents WHERE client_id = ? AND status = 'approved'")
    .all(clientId);
  if (waiting.length === 0) return null;

  const exportId = Number(
    db.prepare('INSERT INTO exports (client_id, created_by) VALUES (?, ?)').run(clientId, userId).lastInsertRowid,
  );
  const mark = db.prepare("UPDATE documents SET status = 'exported', export_id = ? WHERE id = ?");
  const log = db.prepare(
    "INSERT INTO audit_log (document_id, user_id, field, old_value, new_value) VALUES (?, ?, 'status', 'approved', 'exported')",
  );
  for (const { id } of waiting) {
    mark.run(exportId, id);
    log.run(id, userId);
  }
  return exportId;
});

/** A client's export batches, newest first, with totals for checking against the books. */
export function listExports(clientId) {
  return db
    .prepare(
      `SELECT e.id, e.created_at AS createdAt, u.name AS createdBy,
              count(d.id) AS invoiceCount, coalesce(sum(i.total_paise), 0) AS totalPaise
       FROM exports e
       LEFT JOIN users u ON u.id = e.created_by
       LEFT JOIN documents d ON d.export_id = e.id
       LEFT JOIN invoices i ON i.document_id = d.id
       WHERE e.client_id = ? GROUP BY e.id ORDER BY e.id DESC`,
    )
    .all(clientId);
}
