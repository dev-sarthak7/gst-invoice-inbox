import { z } from 'zod';
import { recordChange } from '../audit.js';
import { db } from '../db.js';
import { normaliseGstin } from '../gst/gstin.js';
import { financialYearId, getInvoiceByDocument } from '../invoices.js';
import { validateDocument } from '../validation/run.js';

// Empty input means "not on the document", the same as a field the extraction did not find.
const text = z.string().trim().max(200).transform((value) => value || null).nullable();
const gstin = text.transform(normaliseGstin);
const paise = z.number().int().nullable();
const amount = z.number().nonnegative().nullable();

const HEADER_FIELDS = {
  supplierName: { column: 'supplier_name', schema: text },
  supplierGstin: { column: 'supplier_gstin', schema: gstin },
  buyerGstin: { column: 'buyer_gstin', schema: gstin },
  invoiceNumber: { column: 'invoice_number', schema: text },
  invoiceDate: { column: 'invoice_date', schema: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable() },
  placeOfSupply: { column: 'place_of_supply', schema: text },
  taxablePaise: { column: 'taxable_paise', schema: paise },
  cgstPaise: { column: 'cgst_paise', schema: paise },
  sgstPaise: { column: 'sgst_paise', schema: paise },
  igstPaise: { column: 'igst_paise', schema: paise },
  roundOffPaise: { column: 'round_off_paise', schema: paise },
  totalPaise: { column: 'total_paise', schema: paise },
};

const LINE_FIELDS = {
  description: { column: 'description', schema: text },
  hsnCode: { column: 'hsn_code', schema: text },
  quantity: { column: 'quantity', schema: amount },
  unitPricePaise: { column: 'unit_price_paise', schema: paise },
  taxRate: { column: 'tax_rate', schema: amount },
  taxablePaise: { column: 'taxable_paise', schema: paise },
};

const shapeOf = (fields) =>
  Object.fromEntries(Object.entries(fields).map(([name, { schema }]) => [name, schema]));

/** The body of a save: any header fields that changed and, if lines changed, the full list of lines. */
export const editSchema = z.strictObject({
  invoice: z.strictObject(shapeOf(HEADER_FIELDS)).partial().default({}),
  // A line with an id replaces that line; a line without one is new; a missing id is deleted.
  lines: z.array(z.strictObject({ id: z.number().int().optional(), ...shapeOf(LINE_FIELDS) })).max(200).optional(),
});

// Money is logged in rupees, the way staff read it on screen.
const forLog = (name, value) => {
  if (value === null) return null;
  return name.endsWith('Paise') ? (value / 100).toFixed(2) : String(value);
};

const describeLine = (line) =>
  Object.keys(LINE_FIELDS)
    .map((name) => forLog(name, line[name]) ?? '—')
    .join(' | ');

function saveHeader(document, invoice, changes, userId) {
  for (const [name, value] of Object.entries(changes)) {
    if (value === invoice[name]) continue;
    db.prepare(`UPDATE invoices SET ${HEADER_FIELDS[name].column} = ? WHERE id = ?`).run(value, invoice.id);
    recordChange(document.id, userId, name, forLog(name, invoice[name]), forLog(name, value));
  }
  if ('invoiceDate' in changes) {
    db.prepare('UPDATE invoices SET financial_year_id = ? WHERE id = ?').run(
      financialYearId(document.client_id, changes.invoiceDate),
      invoice.id,
    );
  }
}

function saveLines(document, invoice, current, submitted, userId) {
  const columns = Object.values(LINE_FIELDS).map(({ column }) => column);
  const insert = db.prepare(
    `INSERT INTO line_items (invoice_id, ${columns.join(', ')}) VALUES (?, ${columns.map(() => '?').join(', ')})`,
  );

  const kept = new Set(submitted.map((line) => line.id));
  for (const [index, line] of current.entries()) {
    if (kept.has(line.id)) continue;
    db.prepare('DELETE FROM line_items WHERE id = ?').run(line.id);
    recordChange(document.id, userId, `Line ${index + 1} removed`, describeLine(line), null);
  }

  for (const [index, line] of submitted.entries()) {
    const existing = current.find((candidate) => candidate.id === line.id);
    if (!existing) {
      insert.run(invoice.id, ...Object.keys(LINE_FIELDS).map((name) => line[name]));
      recordChange(document.id, userId, `Line ${index + 1} added`, null, describeLine(line));
      continue;
    }
    for (const [name, { column }] of Object.entries(LINE_FIELDS)) {
      if (line[name] === existing[name]) continue;
      db.prepare(`UPDATE line_items SET ${column} = ? WHERE id = ?`).run(line[name], line.id);
      recordChange(document.id, userId, `lines.${index + 1}.${name}`, forLog(name, existing[name]), forLog(name, line[name]));
    }
  }
}

/** Thrown when a request is valid but the document is in the wrong state for it. */
export class ConflictError extends Error {}

/**
 * Saves a reviewer's corrections, logs every changed field and runs the rules again.
 * @param {{ invoice: object, lines?: object[] }} edit  Parsed with editSchema.
 */
export const saveEdit = db.transaction((documentId, edit, userId) => {
  const document = db.prepare('SELECT * FROM documents WHERE id = ?').get(documentId);
  if (!['extracted', 'needs_review'].includes(document.status)) {
    throw new ConflictError('Reopen this invoice before changing it.');
  }
  const { invoice, lines } = getInvoiceByDocument(documentId);

  if (edit.lines) {
    const known = new Set(lines.map((line) => line.id));
    if (edit.lines.some((line) => line.id !== undefined && !known.has(line.id))) {
      throw new ConflictError('A line was changed by someone else. Reload the invoice and try again.');
    }
    saveLines(document, invoice, lines, edit.lines, userId);
  }
  saveHeader(document, invoice, edit.invoice, userId);
  validateDocument(documentId);
});
