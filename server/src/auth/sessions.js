import { createHash, randomBytes } from 'node:crypto';
import { db } from '../db.js';
import { getUser } from './users.js';

export const SESSION_COOKIE = 'gst_inbox_session';
// A working day: staff sign in each morning.
export const SESSION_HOURS = 12;

const hashToken = (token) => createHash('sha256').update(token).digest('hex');

/** Starts a session and returns the token to put in the user's cookie. */
export function createSession(userId) {
  db.prepare("DELETE FROM sessions WHERE expires_at <= datetime('now')").run();
  const token = randomBytes(32).toString('base64url');
  db.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, datetime('now', ?))").run(
    hashToken(token),
    userId,
    `+${SESSION_HOURS} hours`,
  );
  return token;
}

/** The signed-in user for a cookie token, or null if the session is unknown or has expired. */
export function getSessionUser(token) {
  if (!token) return null;
  const userId = db
    .prepare("SELECT user_id FROM sessions WHERE token_hash = ? AND expires_at > datetime('now')")
    .pluck()
    .get(hashToken(token));
  return userId ? getUser(userId) : null;
}

export function endSession(token) {
  if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
}
