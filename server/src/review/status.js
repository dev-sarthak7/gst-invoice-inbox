import { recordChange } from '../audit.js';
import { db } from '../db.js';
import { BLOCKING_RULES } from '../gst/validate.js';
import { getInvoiceByDocument } from '../invoices.js';
import { ConflictError } from './edit.js';

const ACTIONS = {
  approve: { from: ['extracted', 'needs_review'], to: 'approved' },
  reject: { from: ['extracted', 'needs_review'], to: 'rejected' },
  // An exported invoice is already in the client's books, so it stays as it is.
  reopen: { from: ['approved', 'rejected'], to: null },
};

/**
 * Approves, rejects or reopens a document and logs the change.
 * @param {'approve' | 'reject' | 'reopen'} action
 * @param {{ acceptFailedChecks?: boolean }} options  Approving with failed checks needs this set.
 * @returns {string} The new status.
 */
export const changeStatus = db.transaction((documentId, action, userId, options = {}) => {
  const document = db.prepare('SELECT id, status FROM documents WHERE id = ?').get(documentId);
  const { from, to } = ACTIONS[action];
  if (!from.includes(document.status)) {
    throw new ConflictError(`This invoice is ${document.status.replace('_', ' ')} and cannot be changed that way.`);
  }
  const { checks } = getInvoiceByDocument(documentId) ?? { checks: [] };

  if (action === 'approve') {
    const blocking = checks.find((check) => check.blocking);
    if (blocking) throw new ConflictError(`Correct this before approving: ${blocking.message}`);
    if (checks.length > 0 && !options.acceptFailedChecks) {
      throw new ConflictError('This invoice has failed checks. Confirm that you have compared them with the document.');
    }
  }

  const status = to ?? (checks.length > 0 ? 'needs_review' : 'extracted');
  db.prepare('UPDATE documents SET status = ? WHERE id = ?').run(status, documentId);
  recordChange(documentId, userId, 'status', document.status, status);
  return status;
});
