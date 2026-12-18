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

let server;

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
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

/**
 * Starts the API on a free port and returns a function that signs a user in.
 * The signed-in client is a fetch that sends the session cookie and returns { status, body }.
 */
export async function startApi() {
  const { createApp } = await import('../src/app.js');
  server = createApp().listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}/api`;

  const call = (cookie) => async (path, options = {}) => {
    const isJson = options.body && !(options.body instanceof FormData);
    const response = await fetch(base + path, {
      ...options,
      headers: { ...(cookie ? { cookie } : {}), ...(isJson ? { 'content-type': 'application/json' } : {}) },
      body: isJson ? JSON.stringify(options.body) : options.body,
    });
    const text = await response.text();
    let body = text;
    try {
      body = JSON.parse(text);
    } catch {
      // Not JSON: a file download or an empty answer.
    }
    return { status: response.status, body, headers: response.headers };
  };

  const anonymous = call(null);
  async function signIn(email, password) {
    const response = await anonymous('/login', { method: 'POST', body: { email, password } });
    if (response.status !== 200) throw new Error(`Sign-in failed for ${email}: ${response.status}`);
    return call(response.headers.get('set-cookie').split(';')[0]);
  }
  return { anonymous, signIn };
}
