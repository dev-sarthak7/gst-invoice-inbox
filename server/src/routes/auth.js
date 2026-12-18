import { Router } from 'express';
import { readCookie, requireLogin } from '../auth/access.js';
import { hashPassword, verifyPassword } from '../auth/passwords.js';
import { SESSION_COOKIE, SESSION_HOURS, createSession, endSession } from '../auth/sessions.js';
import { findUserByEmail, getUser } from '../auth/users.js';

// After this many wrong passwords for one email address, sign-in is refused for a while.
const MAX_FAILURES = 5;
const LOCK_MINUTES = 15;
const failures = new Map();

// Checked when the email is unknown, so that a wrong email takes as long to refuse as a wrong password.
const UNKNOWN_USER_HASH = hashPassword('no such user');

function isLocked(email) {
  const entry = failures.get(email);
  if (!entry) return false;
  if (Date.now() > entry.until) {
    failures.delete(email);
    return false;
  }
  return entry.count >= MAX_FAILURES;
}

function recordFailure(email) {
  const entry = failures.get(email) ?? { count: 0 };
  failures.set(email, { count: entry.count + 1, until: Date.now() + LOCK_MINUTES * 60_000 });
}

export const authRouter = Router();

authRouter.post('/login', (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (!email || !password) return res.status(400).json({ error: 'Enter your email address and password.' });
  if (isLocked(email)) {
    return res.status(429).json({ error: `Too many wrong passwords. Try again in ${LOCK_MINUTES} minutes.` });
  }

  const user = findUserByEmail(email);
  if (!verifyPassword(password, user?.password_hash ?? UNKNOWN_USER_HASH) || !user) {
    recordFailure(email);
    console.warn(`Failed sign-in for ${email}`);
    return res.status(401).json({ error: 'The email address or password is wrong.' });
  }

  failures.delete(email);
  res.cookie(SESSION_COOKIE, createSession(user.id), {
    httpOnly: true, // not readable by scripts in the page
    sameSite: 'strict', // never sent on requests that start on another site
    secure: req.secure,
    maxAge: SESSION_HOURS * 3_600_000,
    path: '/',
  });
  console.log(`User ${user.id} signed in`);
  res.json(getUser(user.id));
});

authRouter.post('/logout', (req, res) => {
  endSession(readCookie(req, SESSION_COOKIE));
  res.clearCookie(SESSION_COOKIE, { path: '/' });
  res.status(204).end();
});

authRouter.get('/me', requireLogin, (req, res) => {
  res.json(req.user);
});
