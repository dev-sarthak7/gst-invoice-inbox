import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';

// The database module reads STORAGE_DIR when it loads, so set it before importing.
const storageDir = mkdtempSync(join(tmpdir(), 'gst-inbox-test-'));
process.env.STORAGE_DIR = storageDir;
const { db } = await import('../src/db.js');
const { saveInvoice } = await import('../src/extraction/save.js');
const { validateDocument } = await import('../src/validation/run.js');

after(() => {
  db.close();
  rmSync(storageDir, { recursive: true, force: true });
});

const addClient = (name, gstin) =>
  Number(db.prepare('INSERT INTO clients (name, gstin) VALUES (?, ?)').run(name, gstin).lastInsertRowid);
const orange = addClient('Orange City Traders', '27AOGCL6887Z1Z2');
const deccan = addClient('Deccan Office Mart', '29LAWCM8367U1ZE');

const fields = {
  supplierName: 'Malwa Paper House',
  supplierGstin: '23YWWCY6385E1ZR',
  buyerGstin: '27AOGCL6887Z1Z2',
  invoiceNumber: 'MAL/26-27/1000',
  invoiceDate: '2026-06-19',
  placeOfSupply: '27',
  taxableValue: 10000,
  cgst: 0,
  sgst: 0,
  igst: 1800,
  roundOff: 0,
  total: 11800,
  lines: [{ description: 'USB keyboard', hsnCode: '8471', quantity: 20, unitPrice: 500, taxRate: 18, taxableValue: 10000 }],
};

let uploads = 0;
/** Stores a document with the given fields and returns the rules it fails. */
function addInvoice(clientId, overrides = {}) {
  uploads++;
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO documents (client_id, original_name, stored_path, mime_type, sha256)
       VALUES (?, ?, ?, 'application/pdf', ?)`,
    )
    .run(clientId, `upload-${uploads}.pdf`, `upload-${uploads}.pdf`, `hash-${uploads}`);
  const document = db.prepare('SELECT * FROM documents WHERE id = ?').get(lastInsertRowid);
  saveInvoice(document, { ...fields, ...overrides }, { source: 'pdf_text', ocrConfidence: null });
  const checks = validateDocument(document.id);
  const { status } = db.prepare('SELECT status FROM documents WHERE id = ?').get(document.id);
  return { ruleCodes: checks.map((check) => check.ruleCode), messages: checks.map((check) => check.message), status };
}

test('the first copy of an invoice is clean and stays out of the review queue', () => {
  const first = addInvoice(orange);
  assert.deepEqual(first.ruleCodes, []);
  assert.equal(first.status, 'extracted');
});

test('a second copy in the same client and year is flagged and sent to review', () => {
  const second = addInvoice(orange);
  assert.deepEqual(second.ruleCodes, ['duplicate']);
  assert.match(second.messages[0], /upload-1\.pdf/);
  assert.equal(second.status, 'needs_review');
});

test('spacing and letter case in the invoice number do not hide a duplicate', () => {
  assert.deepEqual(addInvoice(orange, { invoiceNumber: 'mal/26-27/10 00' }).ruleCodes, ['duplicate']);
});

test('the same number from another supplier is not a duplicate', () => {
  assert.deepEqual(addInvoice(orange, { supplierGstin: '23IKYCQ6472E1Z5' }).ruleCodes, []);
});

test('the same number in another financial year is not a duplicate', () => {
  assert.deepEqual(addInvoice(orange, { invoiceDate: '2026-03-31' }).ruleCodes, []);
});

test("another client's copy is not reported as a duplicate", () => {
  // It fails only because the invoice is billed to Orange City Traders, not to this client.
  assert.deepEqual(addInvoice(deccan).ruleCodes, ['buyer_not_client']);
});
