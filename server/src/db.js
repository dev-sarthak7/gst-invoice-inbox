import { mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

const storageDir = fileURLToPath(new URL('../storage/', import.meta.url));
mkdirSync(storageDir, { recursive: true });

export const db = new Database(`${storageDir}app.db`);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));
