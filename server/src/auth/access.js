import { db } from '../db.js';
import { SESSION_COOKIE, getSessionUser } from './sessions.js';

/** Reads one cookie from the request without a cookie library. */
export function readCookie(req, name) {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [key, ...value] = part.trim().split('=');
    if (key === name) return decodeURIComponent(value.join('='));
  }
  return null;
}

/** Every route after this one needs a signed-in user, available as req.user. */
export function requireLogin(req, res, next) {
  req.user = getSessionUser(readCookie(req, SESSION_COOKIE));
  if (!req.user) return res.status(401).json({ error: 'Sign in to continue.' });
  next();
}

export function requireAdmin(req, res, next) {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Only an administrator can do this.' });
  next();
}

/** Administrators work on every client; staff only on the clients assigned to them. */
export const canAccessClient = (user, clientId) => user.role === 'admin' || user.clientIds.includes(clientId);

/** A SQL condition and its values that limit a query on client ids to the ones a user may see. */
export function clientFilter(user, column) {
  if (user.role === 'admin') return { sql: '1 = 1', values: [] };
  if (user.clientIds.length === 0) return { sql: '1 = 0', values: [] };
  return { sql: `${column} IN (${user.clientIds.map(() => '?').join(', ')})`, values: user.clientIds };
}

// Something that does not exist and something the user may not see get the same answer,
// so nobody can find out which ids belong to other clients.
function deny(req, res, what) {
  console.warn(`Access refused: user ${req.user.id} asked for ${req.method} ${req.originalUrl}`);
  res.status(404).json({ error: `${what} not found.` });
}

/**
 * Makes :clientId, :documentId and :exportId in a router's paths load the record into
 * req.client, req.document or req.export, and refuse users who are not assigned to its client.
 * Every route that names one of these ids is therefore checked in one place.
 */
export function checkAccessParams(router) {
  router.param('clientId', (req, res, next, id) => {
    req.client = db.prepare('SELECT id, name, gstin FROM clients WHERE id = ?').get(id);
    if (!req.client || !canAccessClient(req.user, req.client.id)) return deny(req, res, 'Client');
    next();
  });

  router.param('documentId', (req, res, next, id) => {
    req.document = db.prepare('SELECT * FROM documents WHERE id = ?').get(id);
    if (!req.document || !canAccessClient(req.user, req.document.client_id)) return deny(req, res, 'Document');
    next();
  });

  router.param('exportId', (req, res, next, id) => {
    req.export = db
      .prepare(
        `SELECT e.id, e.client_id AS clientId, e.created_at AS createdAt, c.name AS clientName
         FROM exports e JOIN clients c ON c.id = e.client_id WHERE e.id = ?`,
      )
      .get(id);
    if (!req.export || !canAccessClient(req.user, req.export.clientId)) return deny(req, res, 'Export');
    next();
  });

  return router;
}
