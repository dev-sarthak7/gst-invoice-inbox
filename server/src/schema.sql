CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'staff' CHECK (role IN ('admin', 'staff'))
);

CREATE TABLE IF NOT EXISTS clients (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  gstin TEXT NOT NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS user_clients (
  user_id INTEGER NOT NULL REFERENCES users(id),
  client_id INTEGER NOT NULL REFERENCES clients(id),
  PRIMARY KEY (user_id, client_id)
);

CREATE TABLE IF NOT EXISTS financial_years (
  id INTEGER PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  label TEXT NOT NULL,
  UNIQUE (client_id, label)
);

CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY,
  client_id INTEGER NOT NULL REFERENCES clients(id),
  original_name TEXT NOT NULL,
  stored_path TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'uploaded'
    CHECK (status IN ('uploaded', 'extracted', 'needs_review', 'approved', 'exported', 'failed')),
  error_message TEXT,
  uploaded_by INTEGER REFERENCES users(id),
  uploaded_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Money is stored in paise (integers) so that totals compare exactly.
CREATE TABLE IF NOT EXISTS invoices (
  id INTEGER PRIMARY KEY,
  document_id INTEGER NOT NULL UNIQUE REFERENCES documents(id),
  financial_year_id INTEGER REFERENCES financial_years(id),
  supplier_name TEXT,
  supplier_gstin TEXT,
  buyer_gstin TEXT,
  invoice_number TEXT,
  invoice_date TEXT,
  place_of_supply TEXT,
  taxable_paise INTEGER,
  cgst_paise INTEGER,
  sgst_paise INTEGER,
  igst_paise INTEGER,
  round_off_paise INTEGER,
  total_paise INTEGER
);

CREATE INDEX IF NOT EXISTS invoices_duplicate_lookup
  ON invoices (financial_year_id, supplier_gstin, invoice_number);

CREATE TABLE IF NOT EXISTS line_items (
  id INTEGER PRIMARY KEY,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  description TEXT,
  hsn_code TEXT,
  quantity REAL,
  unit_price_paise INTEGER,
  tax_rate REAL,
  taxable_paise INTEGER
);

CREATE TABLE IF NOT EXISTS validation_results (
  id INTEGER PRIMARY KEY,
  invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  rule_code TEXT NOT NULL,
  field TEXT,
  message TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY,
  user_id INTEGER REFERENCES users(id),
  invoice_id INTEGER REFERENCES invoices(id),
  field TEXT NOT NULL,
  old_value TEXT,
  new_value TEXT,
  changed_at TEXT NOT NULL DEFAULT (datetime('now'))
);
