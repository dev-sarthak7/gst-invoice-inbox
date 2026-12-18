import { db } from '../db.js';
import { PROVIDER, configurationProblem } from './fields.js';
import { QuotaError, processDocument } from './process.js';

// How many documents are read at the same time. With the Gemini API the gain is in not waiting
// for one slow answer; a local model answers one request at a time, so more workers only queue up.
const WORKERS = Number(process.env.EXTRACTION_WORKERS) || (PROVIDER === 'ollama' ? 1 : 3);

// When the key's quota is used up there is no point in asking again soon, so the queue rests
// for at most this long and then tries one document to see whether the quota is back.
const MAX_PAUSE_MS = 60 * 60_000;

let started = false;
let pausedUntil = 0;
const active = new Set();

function nextDocument() {
  const waiting = db.prepare("SELECT * FROM documents WHERE status = 'uploaded' ORDER BY id").all();
  return waiting.find((document) => !active.has(document.id)) ?? null;
}

async function work() {
  for (let document = nextDocument(); document; document = nextDocument()) {
    active.add(document.id);
    try {
      await processDocument(document);
    } catch (error) {
      if (!(error instanceof QuotaError)) throw error;
      pause(error);
      return;
    } finally {
      active.delete(document.id);
    }
  }
}

function pause(error) {
  if (Date.now() < pausedUntil) return;
  const waitMs = Math.min(error.waitSeconds * 1000, MAX_PAUSE_MS);
  pausedUntil = Date.now() + waitMs;
  console.warn(`${error.message} Waiting documents will be tried again in ${Math.round(waitMs / 60_000)} minutes.`);
  setTimeout(wakeQueue, waitMs).unref();
}

/**
 * Tells the queue that documents may be waiting. Safe to call at any time and as often as needed.
 * Documents with the status "uploaded" are the queue, so nothing is lost if the server restarts.
 */
export function wakeQueue() {
  // While a setting is missing nothing can be read, so documents wait until the server is restarted.
  if (!started || configurationProblem() || Date.now() < pausedUntil) return;
  for (let free = WORKERS - active.size; free > 0; free--) {
    work().catch((error) => console.error(`Document queue stopped: ${error.message}`));
  }
}

/** Switches background reading on and picks up anything left waiting. Called once by the server. */
export function startQueue() {
  started = true;
  wakeQueue();
}

export const queueStatus = () => ({
  waiting: db.prepare("SELECT count(*) FROM documents WHERE status = 'uploaded'").pluck().get(),
  reading: active.size,
  // True while the AI key's quota is used up and the queue is resting.
  quotaUsedUp: Date.now() < pausedUntil,
});
