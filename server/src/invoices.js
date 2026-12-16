import { db } from './db.js';

/** The invoice extracted from a document, with its lines and failed checks, or null. */
export function getInvoiceByDocument(documentId) {
  const invoice = db
    .prepare(
      `SELECT id, financial_year_id AS financialYearId, supplier_name AS supplierName,
              supplier_gstin AS supplierGstin, buyer_gstin AS buyerGstin,
              invoice_number AS invoiceNumber, invoice_date AS invoiceDate,
              place_of_supply AS placeOfSupply, taxable_paise AS taxablePaise,
              cgst_paise AS cgstPaise, sgst_paise AS sgstPaise, igst_paise AS igstPaise,
              round_off_paise AS roundOffPaise, total_paise AS totalPaise
       FROM invoices WHERE document_id = ?`,
    )
    .get(documentId);
  if (!invoice) return null;

  const lines = db
    .prepare(
      `SELECT id, description, hsn_code AS hsnCode, quantity, unit_price_paise AS unitPricePaise,
              tax_rate AS taxRate, taxable_paise AS taxablePaise
       FROM line_items WHERE invoice_id = ? ORDER BY id`,
    )
    .all(invoice.id);

  const checks = db
    .prepare(
      'SELECT rule_code AS ruleCode, field, message FROM validation_results WHERE invoice_id = ? ORDER BY id',
    )
    .all(invoice.id);

  return { invoice, lines, checks };
}
