import { db } from '../db.js';

const toPaise = (rupees) => (rupees === null ? null : Math.round(rupees * 100));

// The Indian financial year runs from April to March, for example 2026-27.
function financialYearId(clientId, isoDate) {
  if (!isoDate) return null;
  const [year, month] = isoDate.split('-').map(Number);
  const start = month >= 4 ? year : year - 1;
  const label = `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
  db.prepare('INSERT OR IGNORE INTO financial_years (client_id, label) VALUES (?, ?)').run(clientId, label);
  return db
    .prepare('SELECT id FROM financial_years WHERE client_id = ? AND label = ?')
    .get(clientId, label).id;
}

/**
 * Stores freshly extracted fields for a document, replacing any earlier extraction,
 * and records how the document's text was read.
 */
export const saveInvoice = db.transaction((document, fields, { source, ocrConfidence }) => {
  db.prepare('DELETE FROM invoices WHERE document_id = ?').run(document.id);

  const { lastInsertRowid: invoiceId } = db
    .prepare(
      `INSERT INTO invoices (document_id, financial_year_id, supplier_name, supplier_gstin,
         buyer_gstin, invoice_number, invoice_date, place_of_supply, taxable_paise,
         cgst_paise, sgst_paise, igst_paise, round_off_paise, total_paise)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      document.id,
      financialYearId(document.client_id, fields.invoiceDate),
      fields.supplierName,
      fields.supplierGstin,
      fields.buyerGstin,
      fields.invoiceNumber,
      fields.invoiceDate,
      fields.placeOfSupply,
      toPaise(fields.taxableValue),
      toPaise(fields.cgst),
      toPaise(fields.sgst),
      toPaise(fields.igst),
      toPaise(fields.roundOff),
      toPaise(fields.total),
    );

  const insertLine = db.prepare(
    `INSERT INTO line_items (invoice_id, description, hsn_code, quantity, unit_price_paise,
       tax_rate, taxable_paise) VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const line of fields.lines) {
    insertLine.run(
      invoiceId,
      line.description,
      line.hsnCode,
      line.quantity,
      toPaise(line.unitPrice),
      line.taxRate,
      toPaise(line.taxableValue),
    );
  }

  db.prepare(
    `UPDATE documents SET status = 'extracted', error_message = NULL, text_source = ?, ocr_confidence = ?
     WHERE id = ?`,
  ).run(source, ocrConfidence, document.id);
});
