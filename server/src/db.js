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
db.exec(readFileSync(new URL('./schema.sql', import.meta.url), 'utf8'));

// Changes made after the first schema. Each runs once; SQLite's user_version records how many have run.
const MIGRATIONS = [
  `ALTER TABLE documents ADD COLUMN text_source TEXT CHECK (text_source IN ('pdf_text', 'ocr'));
   ALTER TABLE documents ADD COLUMN ocr_confidence INTEGER;`,

  // Adds export batches and the "rejected" status. SQLite cannot change a CHECK constraint,
  // so the documents table is rebuilt. The audit log, still empty, now points at documents:
  // re-extraction replaces an invoice row, and status changes belong to the document.
  `CREATE TABLE exports (
     id INTEGER PRIMARY KEY,
     client_id INTEGER NOT NULL REFERENCES clients(id),
     created_by INTEGER REFERENCES users(id),
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   );

   CREATE TABLE documents_rebuilt (
     id INTEGER PRIMARY KEY,
     client_id INTEGER NOT NULL REFERENCES clients(id),
     original_name TEXT NOT NULL,
     stored_path TEXT NOT NULL,
     mime_type TEXT NOT NULL,
     sha256 TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'uploaded'
       CHECK (status IN ('uploaded', 'extracted', 'needs_review', 'approved', 'rejected', 'exported', 'failed')),
     error_message TEXT,
     uploaded_by INTEGER REFERENCES users(id),
     uploaded_at TEXT NOT NULL DEFAULT (datetime('now')),
     text_source TEXT CHECK (text_source IN ('pdf_text', 'ocr')),
     ocr_confidence INTEGER,
     export_id INTEGER REFERENCES exports(id)
   );
   INSERT INTO documents_rebuilt (id, client_id, original_name, stored_path, mime_type, sha256, status,
       error_message, uploaded_by, uploaded_at, text_source, ocr_confidence)
     SELECT id, client_id, original_name, stored_path, mime_type, sha256, status,
       error_message, uploaded_by, uploaded_at, text_source, ocr_confidence FROM documents;
   DROP TABLE documents;
   ALTER TABLE documents_rebuilt RENAME TO documents;
   CREATE INDEX documents_by_client_status ON documents (client_id, status);

   DROP TABLE audit_log;
   CREATE TABLE audit_log (
     id INTEGER PRIMARY KEY,
     user_id INTEGER REFERENCES users(id),
     document_id INTEGER NOT NULL REFERENCES documents(id),
     field TEXT NOT NULL,
     old_value TEXT,
     new_value TEXT,
     changed_at TEXT NOT NULL DEFAULT (datetime('now'))
   );
   CREATE INDEX audit_log_by_document ON audit_log (document_id);`,

  // Logins. Only a hash of each session token is stored, so a copy of the database cannot be used to sign in.
  `CREATE TABLE sessions (
     token_hash TEXT PRIMARY KEY,
     user_id INTEGER NOT NULL REFERENCES users(id),
     expires_at TEXT NOT NULL
   );`,
];

// Rebuilding a table that others refer to only works while foreign keys are switched off,
// and that switch has no effect inside a transaction.
db.pragma('foreign_keys = OFF');
const applied = db.pragma('user_version', { simple: true });
for (let version = applied; version < MIGRATIONS.length; version++) {
  db.transaction(() => {
    db.exec(MIGRATIONS[version]);
    db.pragma(`user_version = ${version + 1}`);
  })();
}
db.pragma('foreign_keys = ON');
const broken = db.pragma('foreign_key_check');
if (broken.length > 0) throw new Error(`Database upgrade left ${broken.length} broken references.`);
