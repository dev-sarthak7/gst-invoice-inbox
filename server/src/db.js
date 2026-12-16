import { mkdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';

// STORAGE_DIR lets tests and other installs keep their data somewhere else.
export const storageDir = process.env.STORAGE_DIR
  ? resolve(process.env.STORAGE_DIR)
  : fileURLToPath(new URL('../storage', import.meta.url));
export const uploadDir = join(storageDir, 'uploads');
mkdirSync(uploadDir, { recursive: true });

export const db = new Database(join(storageDir, 'app.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));

// Changes made after the first schema. Each runs once; SQLite's user_version records how many have run.
const MIGRATIONS = [
  `ALTER TABLE documents ADD COLUMN text_source TEXT CHECK (text_source IN ('pdf_text', 'ocr'));
   ALTER TABLE documents ADD COLUMN ocr_confidence INTEGER;`,
];

const applied = db.pragma('user_version', { simple: true });
for (let version = applied; version < MIGRATIONS.length; version++) {
  db.transaction(() => {
    db.exec(MIGRATIONS[version]);
    db.pragma(`user_version = ${version + 1}`);
  })();
}
