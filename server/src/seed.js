import { readFileSync } from 'node:fs';
import { db } from './db.js';

// Adds the three sample clients. Safe to run on every start.
export function seedSampleClients() {
  const file = new URL('../samples/invoices.json', import.meta.url);
  const { clients } = JSON.parse(readFileSync(file, 'utf8'));
  const insert = db.prepare('INSERT OR IGNORE INTO clients (name, gstin) VALUES (?, ?)');
  for (const client of clients) insert.run(client.name, client.gstin);
}
