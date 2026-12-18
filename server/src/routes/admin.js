import { Router } from 'express';
import { z } from 'zod';
import { clientFilter, requireAdmin } from '../auth/access.js';
import { MIN_PASSWORD_LENGTH } from '../auth/passwords.js';
import { countAdmins, createUser, getUser, listUsers, updateUser } from '../auth/users.js';
import { db } from '../db.js';
import { hasGstinFormat, hasValidCheckDigit, normaliseGstin } from '../gst/gstin.js';

const name = z.string().trim().min(1, 'Enter a name.').max(120);
const password = z.string().min(MIN_PASSWORD_LENGTH, `Use at least ${MIN_PASSWORD_LENGTH} characters for the password.`).max(200);
const access = {
  role: z.enum(['admin', 'staff']),
  clientIds: z.array(z.number().int()).default([]),
};

const clientSchema = z.strictObject({
  name,
  gstin: z
    .string()
    .transform(normaliseGstin)
    .refine((gstin) => hasGstinFormat(gstin) && hasValidCheckDigit(gstin), 'This is not a valid GSTIN. Check each character.'),
});
const newUserSchema = z.strictObject({ name, email: z.email('Enter a valid email address.').max(200), password, ...access });
const userChangeSchema = z.strictObject({ ...access, password: password.optional() });

/** Parses the request body, or answers 400 with the first problem and returns null. */
function parseBody(schema, req, res) {
  const result = schema.safeParse(req.body);
  if (result.success) return result.data;
  res.status(400).json({ error: result.error.issues[0].message });
  return null;
}

const isUniqueError = (error) => error.code === 'SQLITE_CONSTRAINT_UNIQUE';

export const adminRouter = Router();

// The clients the signed-in user may work on.
adminRouter.get('/clients', (req, res) => {
  const visible = clientFilter(req.user, 'id');
  res.json(db.prepare(`SELECT id, name, gstin FROM clients WHERE ${visible.sql} ORDER BY name`).all(...visible.values));
});

adminRouter.post('/clients', requireAdmin, (req, res, next) => {
  const client = parseBody(clientSchema, req, res);
  if (!client) return;
  try {
    const { lastInsertRowid } = db.prepare('INSERT INTO clients (name, gstin) VALUES (?, ?)').run(client.name, client.gstin);
    console.log(`User ${req.user.id} added client ${lastInsertRowid}`);
    res.status(201).json({ id: Number(lastInsertRowid), ...client });
  } catch (error) {
    if (isUniqueError(error)) return res.status(409).json({ error: 'A client with this GSTIN already exists.' });
    next(error);
  }
});

adminRouter.get('/users', requireAdmin, (req, res) => {
  res.json(listUsers());
});

adminRouter.post('/users', requireAdmin, (req, res, next) => {
  const user = parseBody(newUserSchema, req, res);
  if (!user) return;
  try {
    const id = createUser(user);
    console.log(`User ${req.user.id} added user ${id}`);
    res.status(201).json(getUser(id));
  } catch (error) {
    if (isUniqueError(error)) return res.status(409).json({ error: 'A user with this email address already exists.' });
    if (error.code === 'SQLITE_CONSTRAINT_FOREIGNKEY') return res.status(400).json({ error: 'One of the clients does not exist.' });
    next(error);
  }
});

adminRouter.put('/users/:userId', requireAdmin, (req, res, next) => {
  const existing = getUser(req.params.userId);
  if (!existing) return res.status(404).json({ error: 'User not found.' });
  const change = parseBody(userChangeSchema, req, res);
  if (!change) return;
  if (existing.role === 'admin' && change.role !== 'admin' && countAdmins() === 1) {
    return res.status(409).json({ error: 'This is the only administrator. Make someone else an administrator first.' });
  }
  try {
    updateUser(existing.id, change);
    console.log(`User ${req.user.id} changed user ${existing.id}`);
    res.json(getUser(existing.id));
  } catch (error) {
    if (error.code === 'SQLITE_CONSTRAINT_FOREIGNKEY') return res.status(400).json({ error: 'One of the clients does not exist.' });
    next(error);
  }
});
