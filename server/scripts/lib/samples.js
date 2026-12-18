import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const samplesDir = fileURLToPath(new URL('../../samples/', import.meta.url));
// What the extraction pipeline returned for each sample document, written by "npm run accuracy".
export const extractionsFile = `${samplesDir}extractions.json`;

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

/** The sample clients and the true values behind the 150 sample documents. */
export const readSampleData = () => readJson(`${samplesDir}invoices.json`);

export const readSampleUsers = () => readJson(`${samplesDir}users.json`).users;

/** Stored extraction results by invoice id, or an empty object if the accuracy run has not been done. */
export const readExtractions = () => (existsSync(extractionsFile) ? readJson(extractionsFile) : {});

/** The file name and contents of a sample document, which is either a PDF or a photo. */
export function readSampleDocument(invoiceId) {
  const name = existsSync(`${samplesDir}documents/${invoiceId}.pdf`) ? `${invoiceId}.pdf` : `${invoiceId}.jpg`;
  return { name, buffer: readFileSync(`${samplesDir}documents/${name}`) };
}

/**
 * Adds the sample clients and their documents to the database. A document with a stored
 * extraction gets its fields and checks at once; the others wait in the queue to be read.
 * Safe to run again: clients and documents that already exist are left alone.
 * The database modules are passed in so that the caller decides which database is used.
 * @returns {Promise<{ added: number, withFields: number, skipped: number }>}
 */
export async function loadSamples({ db, ingestFile, UploadError, saveInvoice, validateDocument }) {
  const { clients, invoices } = readSampleData();
  const extractions = readExtractions();

  const insertClient = db.prepare('INSERT OR IGNORE INTO clients (name, gstin) VALUES (?, ?)');
  for (const client of clients) insertClient.run(client.name, client.gstin);
  const clientId = (gstin) => db.prepare('SELECT id FROM clients WHERE gstin = ?').pluck().get(gstin);

  const result = { added: 0, withFields: 0, skipped: 0 };
  for (const invoice of invoices) {
    let document;
    try {
      document = await ingestFile({ clientId: clientId(invoice.clientGstin), ...readSampleDocument(invoice.id), userId: null });
    } catch (error) {
      if (!(error instanceof UploadError) || error.status !== 409) throw error;
      result.skipped++;
      continue;
    }
    result.added++;

    const extraction = extractions[invoice.id];
    if (!extraction) continue;
    saveInvoice(db.prepare('SELECT * FROM documents WHERE id = ?').get(document.id), extraction.fields, extraction);
    validateDocument(document.id);
    result.withFields++;
  }
  return result;
}
