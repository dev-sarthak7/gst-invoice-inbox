// Loads the sample clients, sample sign-ins and the 150 sample invoices. Safe to run again.
import { copyFileSync, existsSync } from 'node:fs';
import { createUser, findUserByEmail } from '../src/auth/users.js';
import { db } from '../src/db.js';
import { UploadError, ingestFile } from '../src/extraction/ingest.js';
import { saveInvoice } from '../src/extraction/save.js';
import { validateDocument } from '../src/validation/run.js';
import { loadSamples, readSampleUsers } from './lib/samples.js';

// The server reads its settings from server/.env; start it from the example on a new installation.
const envFile = new URL('../.env', import.meta.url);
if (!existsSync(envFile)) {
  copyFileSync(new URL('../.env.example', import.meta.url), envFile);
  console.log('Created server/.env. Open it and choose how documents are read (a Gemini key or Ollama) before uploading new ones.');
}

const samples = await loadSamples({ db, ingestFile, UploadError, saveInvoice, validateDocument });
console.log(
  `Sample invoices: ${samples.added} added (${samples.withFields} with extracted fields), ` +
    `${samples.skipped} already present.`,
);
if (samples.added > samples.withFields) {
  console.log(`${samples.added - samples.withFields} documents will be read after the server starts, once server/.env is filled in.`);
}

const clientIdByName = (name) => db.prepare('SELECT id FROM clients WHERE name = ?').pluck().get(name);
let usersAdded = 0;
for (const user of readSampleUsers()) {
  if (findUserByEmail(user.email)) continue;
  createUser({ ...user, clientIds: user.clients.map(clientIdByName) });
  usersAdded++;
}
console.log(`Sample sign-ins: ${usersAdded} added. They are listed in server/samples/users.json.`);
