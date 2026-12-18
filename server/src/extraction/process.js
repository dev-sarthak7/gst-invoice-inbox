import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { db, uploadDir } from '../db.js';
import { validateDocument } from '../validation/run.js';
import { readDocumentText } from './documentText.js';
import { ExtractionError, extractFields } from './fields.js';
import { saveInvoice } from './save.js';

// The model service answers 429 or 503 when it is rate limited or overloaded.
// The SDK has already retried by then, so wait longer before asking again.
const BUSY_ATTEMPTS = 3;
const BUSY_WAIT_MS = 30_000;

const isBusy = (error) => error.status === 429 || error.status === 503;

// A 429 that asks for a longer wait than this is a used-up quota (for example a daily limit), not a busy moment.
const QUOTA_WAIT_SECONDS = 120;

/** Seconds the service asks us to wait before the next request, or 0 if it does not say. */
function retryAfterSeconds(error) {
  const match = /"retryDelay":\s*"(\d+)(?:\.\d+)?s"/.exec(error.message ?? '');
  return match ? Number(match[1]) : 0;
}

/** Thrown when the key's quota is used up. Carries how long to wait before reading more documents. */
export class QuotaError extends Error {
  constructor(waitSeconds) {
    super(`The AI key's request limit is used up; the service asks to wait ${Math.ceil(waitSeconds / 60)} minutes.`);
    this.waitSeconds = waitSeconds;
  }
}

/** Extracts the fields, waiting and asking again while the model service is busy. */
export async function extractWithPatience(text, source) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await extractFields(text, source);
    } catch (error) {
      if (error.status === 429 && retryAfterSeconds(error) > QUOTA_WAIT_SECONDS) {
        throw new QuotaError(retryAfterSeconds(error));
      }
      if (!isBusy(error) || attempt === BUSY_ATTEMPTS) throw error;
      console.warn(`AI service busy (attempt ${attempt} of ${BUSY_ATTEMPTS}); waiting ${BUSY_WAIT_MS / 1000}s`);
      await wait(BUSY_WAIT_MS);
    }
  }
}

function markFailed(document, message, error) {
  console.error(`Document ${document.id} (${document.original_name}) failed: ${error.message}`);
  db.prepare("UPDATE documents SET status = 'failed', error_message = ? WHERE id = ?").run(message, document.id);
}

/**
 * Reads an uploaded document, extracts its fields and runs the GST rules.
 * The document ends as "extracted", "needs_review" or "failed", and a failure is stored
 * with a message for the person looking at the inbox.
 * @throws {QuotaError} when the key's quota is used up; the document then stays "uploaded".
 */
export async function processDocument(document) {
  const started = Date.now();
  let read;
  try {
    read = await readDocumentText(await readFile(join(uploadDir, document.stored_path)), document.mime_type);
    if (!read.text) throw new Error('no text found');
  } catch (error) {
    return markFailed(document, 'Could not read this document. Upload a clearer scan or the original PDF.', error);
  }

  let fields;
  try {
    fields = await extractWithPatience(read.text, read.source);
  } catch (error) {
    if (error instanceof QuotaError) throw error;
    let message = 'Could not extract the fields. Check the server log, then read this document again.';
    if (error instanceof ExtractionError) message = error.message;
    else if (isBusy(error)) message = 'The AI service was busy and did not answer. Read this document again in a few minutes.';
    return markFailed(document, message, error);
  }

  try {
    saveInvoice(document, fields, read);
    const checks = validateDocument(document.id);
    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    console.log(
      `Document ${document.id} (${document.original_name}) read by ${read.source} in ${seconds}s: ` +
        `${checks.length} failed ${checks.length === 1 ? 'check' : 'checks'}`,
    );
  } catch (error) {
    markFailed(document, 'Could not save the extracted fields. Check the server log.', error);
  }
}
