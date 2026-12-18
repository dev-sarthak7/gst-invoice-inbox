import { db } from '../db.js';
import { hashPassword } from './passwords.js';

const normaliseEmail = (email) => email.trim().toLowerCase();

const clientIdsOf = (userId) =>
  db.prepare('SELECT client_id FROM user_clients WHERE user_id = ? ORDER BY client_id').pluck().all(userId);

/** A user without the password hash, with the ids of the clients they are assigned to. */
export function getUser(id) {
  const user = db.prepare('SELECT id, name, email, role FROM users WHERE id = ?').get(id);
  return user ? { ...user, clientIds: clientIdsOf(id) } : null;
}

/** Includes the password hash; for checking a sign-in only. */
export const findUserByEmail = (email) =>
  db.prepare('SELECT * FROM users WHERE email = ?').get(normaliseEmail(email)) ?? null;

export const listUsers = () =>
  db.prepare('SELECT id FROM users ORDER BY name').pluck().all().map(getUser);

const setClients = (userId, clientIds) => {
  db.prepare('DELETE FROM user_clients WHERE user_id = ?').run(userId);
  const insert = db.prepare('INSERT INTO user_clients (user_id, client_id) VALUES (?, ?)');
  for (const clientId of new Set(clientIds)) insert.run(userId, clientId);
};

/**
 * @param {{ name: string, email: string, password: string, role: 'admin' | 'staff', clientIds?: number[] }} user
 * @returns {number} The new user's id.
 */
export const createUser = db.transaction(({ name, email, password, role, clientIds = [] }) => {
  const { lastInsertRowid } = db
    .prepare('INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)')
    .run(name.trim(), normaliseEmail(email), hashPassword(password), role);
  setClients(lastInsertRowid, clientIds);
  return Number(lastInsertRowid);
});

/** Changes a user's role, assigned clients and, if one is given, password. */
export const updateUser = db.transaction((id, { role, clientIds, password }) => {
  db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, id);
  setClients(id, clientIds);
  if (password) {
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), id);
    // A changed password signs the user out everywhere.
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(id);
  }
});

export const countAdmins = () => db.prepare("SELECT count(*) FROM users WHERE role = 'admin'").pluck().get();
