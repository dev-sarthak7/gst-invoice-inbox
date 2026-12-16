import { db } from './db.js';

/**
 * Records one change to a document. Values are stored as text exactly as shown to staff.
 * @param {number | null} userId  Who made the change; null until logins exist.
 */
export function recordChange(documentId, userId, field, oldValue, newValue) {
  db.prepare(
    'INSERT INTO audit_log (document_id, user_id, field, old_value, new_value) VALUES (?, ?, ?, ?, ?)',
  ).run(documentId, userId, field, oldValue, newValue);
}

/** A document's changes, newest first. */
export function getHistory(documentId) {
  return db
    .prepare(
      `SELECT a.id, a.field, a.old_value AS oldValue, a.new_value AS newValue,
              a.changed_at AS changedAt, u.name AS userName
       FROM audit_log a LEFT JOIN users u ON u.id = a.user_id
       WHERE a.document_id = ? ORDER BY a.id DESC`,
    )
    .all(documentId);
}
