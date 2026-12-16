import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after } from 'node:test';

// The database module reads STORAGE_DIR when it loads, so this file must be imported
// before any module that uses the database. Each test file runs in its own process,
// so each gets its own empty database.
const storageDir = mkdtempSync(join(tmpdir(), 'gst-inbox-test-'));
process.env.STORAGE_DIR = storageDir;

const { db } = await import('../src/db.js');
const { saveInvoice } = await import('../src/extraction/save.js');
const { validateDocument } = await import('../src/validation/run.js');

after(() => {
  db.close();
  rmSync(storageDir, { recursive: true, force: true });
});

export { db };

export const addClient = (name, gstin) =>
  Number(db.prepare('INSERT INTO clients (name, gstin) VALUES (?, ?)').run(name, gstin).lastInsertRowid);

/** A clean inter-state invoice billed to GSTIN 27AOGCL6887Z1Z2, in the shape the extraction returns. */
export const cleanFields = {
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

/** Stores a document with the given fields, runs the rules and returns the document id. */
export function addInvoice(clientId, overrides = {}) {
  uploads++;
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO documents (client_id, original_name, stored_path, mime_type, sha256)
       VALUES (?, ?, ?, 'application/pdf', ?)`,
    )
    .run(clientId, `upload-${uploads}.pdf`, `upload-${uploads}.pdf`, `hash-${uploads}`);
  const document = db.prepare('SELECT * FROM documents WHERE id = ?').get(lastInsertRowid);
  saveInvoice(document, { ...cleanFields, ...overrides }, { source: 'pdf_text', ocrConfidence: null });
  validateDocument(document.id);
  return document.id;
}

export const statusOf = (documentId) =>
  db.prepare('SELECT status FROM documents WHERE id = ?').get(documentId).status;
