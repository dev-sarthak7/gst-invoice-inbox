# GST Invoice Inbox

A purchase invoice inbox for CA firms. Staff upload or drop PDFs, scans and phone photos
of a client's purchase invoices. The product extracts the fields, checks them against GST
rules, sends doubtful invoices to a review queue and exports approved ones to CSV, Tally XML
and a monthly purchase register.

- [What it does](#what-it-does)
- [Install](#install)
- [Configure](#configure)
- [Use](#use)
- [Troubleshoot](#troubleshoot)
- [Back up and uninstall](#back-up-and-uninstall)
- [Develop and test](#develop-and-test)
- [Limits](#limits)

## What it does

| Step | What happens |
| --- | --- |
| Upload | PDF, JPEG and PNG files up to 10 MB, one or many at a time, or dropped into a watched folder. |
| Extract | Text PDFs are read directly. Scans and photos go through Tesseract OCR. A language model then structures the text into fields under a strict schema. |
| Validate | GSTIN format and checksum, buyer GSTIN against the client, place of supply, IGST versus CGST and SGST, line amounts, tax against line rates, invoice total, round off, invoice date, missing fields and duplicates within a client's financial year. |
| Review | The document is shown beside its fields. Each failed rule is explained under the field it concerns, and every field can be corrected. |
| Export | Approved invoices are exported in numbered batches as CSV and as Tally XML purchase vouchers. A monthly purchase register is available on screen and as CSV. |
| Control | Each staff member signs in and sees only the clients assigned to them. Every field edit and status change is kept in a change history. |

## Install

You need:

- **Node.js 22.9 or later**, which includes npm. Check with `node --version`. Get it from <https://nodejs.org>.
- An internet connection during installation, and about 300 MB of free disk space.

Nothing else has to be installed: the database (SQLite) and the OCR engine (Tesseract, with
its English language data) come as npm packages.

The product was developed and tested on macOS with Apple silicon. It has not been tested on
Windows or Linux.

1. Unzip the release and open a terminal in the unzipped folder, `gst-invoice-inbox-1.0.0`.

2. Install everything and load the sample data. This takes a few minutes the first time.

   ```bash
   npm run setup
   ```

   The command installs the packages, builds the web app, creates the settings file
   `server/.env`, and loads three sample clients, three sample sign-ins and the 150 sample
   invoices. It is safe to run again.

3. Start the server.

   ```bash
   npm start
   ```

4. Open <http://127.0.0.1:4000> and sign in with one of the sample accounts:

   | Email address | Password | Role | Sees |
   | --- | --- | --- | --- |
   | `admin@example.com` | `sample-admin-2026` | Administrator | All clients |
   | `rohan@example.com` | `sample-rohan-2026` | Staff | Orange City Traders |
   | `meera@example.com` | `sample-meera-2026` | Staff | Lakeview Hardware, Deccan Office Mart |

   These accounts exist so that the product can be tried at once. Before real use, change
   their passwords or replace them (see [Staff and clients](#staff-and-clients)).

You can now look around with the sample data. To read new documents, choose a language
model first, as described next. Stop the server with Ctrl+C.

## Configure

All settings live in `server/.env`, which `npm run setup` creates from
`server/.env.example`. Restart the server after changing it.

### Choose how documents are read

The language model that structures the fields can run at Google or on your own computer.

**Option 1: Gemini API.** Create a key at <https://aistudio.google.com/apikey> and set:

```
EXTRACTION_PROVIDER=gemini
GEMINI_API_KEY=your-key
```

The text of each document is sent to Google. A free key allows only about 20 requests a
day per model; when that limit is reached, documents stay "Waiting to be read" and are read
automatically after the limit resets.

**Option 2: Ollama, a model on this computer.** Documents never leave the computer and
there is no limit, but reading is slower. Install Ollama from <https://ollama.com>, download
a model, and set:

```bash
ollama pull gemma3:4b
```

```
EXTRACTION_PROVIDER=ollama
```

This option is included in release 1.0.0 but has not yet been measured on the sample set;
see [Limits](#limits).

### All settings

| Setting | Default | Meaning |
| --- | --- | --- |
| `EXTRACTION_PROVIDER` | `gemini` | `gemini` or `ollama`. |
| `GEMINI_API_KEY` | none | Required for `gemini`. |
| `GEMINI_MODEL` | `gemini-3.5-flash` | The Gemini model. |
| `OLLAMA_MODEL` | `gemma3:4b` | The local model. It must be downloaded with `ollama pull`. |
| `OLLAMA_URL` | `http://127.0.0.1:11434` | Where Ollama listens. |
| `PORT` | `4000` | The port of the web app. |
| `HOST` | `127.0.0.1` | The address the server listens on. The default accepts this computer only; `0.0.0.0` lets other computers on the office network connect. |
| `STORAGE_DIR` | `server/storage` | Where the database and the uploaded documents are kept. |
| `WATCH_DIR` | none | A folder to watch for new documents (see [Watched folder](#watched-folder)). |
| `EXTRACTION_WORKERS` | 3 for `gemini`, 1 for `ollama` | How many documents are read at the same time. |
| `TALLY_PURCHASE_LEDGER`, `TALLY_CGST_LEDGER`, `TALLY_SGST_LEDGER`, `TALLY_IGST_LEDGER`, `TALLY_ROUND_OFF_LEDGER` | `Purchases`, `Input CGST`, `Input SGST`, `Input IGST`, `Round Off` | Ledger names written into the Tally export. |

The server speaks plain HTTP. If you set `HOST=0.0.0.0`, use it only on a network you trust,
or put it behind a reverse proxy that provides HTTPS.

## Use

### The daily flow

1. **Dashboard** shows how many documents each client has in each stage. Select a number to
   open those documents.
2. **Inbox**: pick the client at the top right, then choose **Upload invoices** and select
   one or many files. Uploads return at once; documents are read in the background and the
   list refreshes by itself.
3. Each document ends in one of these stages:

   | Stage | Meaning |
   | --- | --- |
   | Waiting to be read | Uploaded; not yet read. |
   | Failed | Could not be read. The reason is shown; choose **Read failed documents again** to retry. |
   | Needs review | At least one rule failed. |
   | Passed checks | Every rule passed. It still has to be approved. |
   | Approved | Ready for export. |
   | Exported | Part of an export batch; can no longer be changed. |
   | Rejected | Set aside by a reviewer, for example a duplicate. |

4. **Review**: open a document. The file is on the left and its fields are on the right.
   Failed rules are explained under the field they concern. Correct a field and choose
   **Save and check again**; all rules run again. Then **Approve** or **Reject**.
   - An invoice with failed checks can be approved only after you confirm that you compared
     it with the document, because some findings are true of the invoice itself.
   - A missing required field or a total that does not add up must be corrected first.
   - Approved and rejected invoices can be reopened. **Change history** at the bottom lists
     who changed what.
5. **Exports**: choose the **Export … approved invoices** button. Every approved invoice that was not
   exported before goes into a new numbered batch, which you can download as CSV or Tally
   XML at any time. The monthly purchase register is on the same screen.

### Importing into Tally

In Tally, choose Import Data, then Vouchers, and select the downloaded XML file. Before
importing, make sure the company has:

- a ledger for each supplier, named exactly as the supplier appears on the invoice;
- the five ledgers named in the `TALLY_*` settings.

The file's structure can be checked against the schema in
`server/src/export/tally-vouchers.xsd`, for example with
`xmllint --noout --schema server/src/export/tally-vouchers.xsd export.xml`.
Tally publishes no official schema, so this one describes the voucher format the product
writes. The import has not been tried in a Tally installation.

### Watched folder

Set `WATCH_DIR` to a folder, for example the one your scanner saves to. The server creates
one folder per client inside it, named by the client's GSTIN. A file placed in a client's
folder is added to that client's inbox within about 15 seconds and moved to `processed`.
A file that cannot be accepted is moved to `rejected`, and the server log says why.

### Staff and clients

An administrator manages both under **Admin**: add a client (the GSTIN is checked), add a
user, and change a user's role, assigned clients or password. Passwords need at least 10
characters.

To create the first administrator of an installation without sample data:

```bash
npm run add-user -- --name "Full Name" --email name@example.com --role admin
```

### Status and logs

- `http://127.0.0.1:4000/api/health` reports whether the server and database work, which
  model is configured, and how many documents are waiting.
- The terminal running `npm start` logs every request, every document read (with the time
  taken and the number of failed checks), failed sign-ins and refused access.

## Troubleshoot

| Problem | What to do |
| --- | --- |
| `npm run setup` stops with an error about `--env-file-if-exists` or an unsupported engine | Node.js is older than 22.9. Install a current version and run the command again. |
| `npm start` says `EADDRINUSE` | Another program uses port 4000. Stop it, or set `PORT` in `server/.env`. |
| The dashboard says "New documents cannot be read yet" | No model is configured. Follow [Choose how documents are read](#choose-how-documents-are-read) and restart the server. |
| The dashboard says the AI key has used up its request limit | The Gemini free tier's daily limit is reached. Waiting documents are read automatically later; a paid key or Ollama removes the limit. |
| A document failed with "Ollama is not answering" | Start the Ollama app, then choose **Read failed documents again**. |
| A document failed with "Ollama does not have the model" | Run the `ollama pull` command shown in the message. |
| A document failed with "Could not read this document" | The scan has no readable text. Upload a clearer scan or the original PDF. |
| An upload is refused | Only PDF, JPEG and PNG files up to 10 MB are accepted, and the same file is accepted only once per client. |
| "Too many wrong passwords" | Wait 15 minutes, or restart the server. |
| A user forgot their password | An administrator sets a new one under Admin, **Change access**. If no administrator can sign in, create another one with `npm run add-user`. |
| An invoice is flagged "billed to GSTIN ..., but ... is registered as ..." | The document was uploaded under the wrong client. Reject it and upload it under the right one. |
| You want to start again with fresh sample data | Stop the server, delete `server/storage`, and run `npm run setup`. |

## Back up and uninstall

Everything the product stores is in one folder: `server/storage` (or `STORAGE_DIR`). It
holds the database `app.db` and the uploaded documents. To back up, stop the server and copy
that folder. To restore, copy it back.

To uninstall:

1. Stop the server with Ctrl+C.
2. Keep a copy of `server/storage` if you need the data.
3. Delete the `gst-invoice-inbox-1.0.0` folder. The product installs nothing outside it.
4. If you used a watched folder, delete it too. If you installed Ollama only for this
   product, remove the model with `ollama rm gemma3:4b` and uninstall the Ollama app.

## Develop and test

```
client/   React web app (Vite)
server/   API, extraction pipeline, GST rules, exports (Express, SQLite)
  src/gst/         GSTIN checks and the validation rules
  src/extraction/  intake, OCR, model call, background queue
  src/review/      field edits, approval, audit entries
  src/export/      CSV, Tally XML and its schema
  src/auth/        passwords, sessions, per-client access
  samples/         150 synthetic invoices, their true values, sample sign-ins
  test/            automated tests
docs/accuracy-report.md   field-level extraction accuracy
```

| Command (in the project folder) | What it does |
| --- | --- |
| `npm test` | Runs the automated tests. They need no model and no network. |
| `npm run accuracy` | Reads the sample documents with the configured model, stores the results in `server/samples/extractions.json` and writes `docs/accuracy-report.md`. An interrupted run continues where it stopped. |
| `npm run release` | Builds `release/gst-invoice-inbox-<version>.zip` from the last commit. |

For development with automatic reload, run `npm run dev` in `server/` and in `client/`, and
open <http://localhost:5173>.

The sample invoices are synthetic. `npm run generate` and `npm run render` in `server/`
recreate them; rendering the photo variants needs `pdftoppm` from Poppler.

## Limits

- **Accuracy is measured on 15 of the 150 samples so far**, all with the Gemini API; see
  `docs/accuracy-report.md`. The Gemini free tier's daily limit stopped the run. For the
  same reason only those 15 sample invoices show extracted fields after installation; the
  other 135, which include every planted error, are read once a model is configured. The
  rules themselves are tested against the true values of all 150 samples (`npm test`).
- The Ollama option has not been run against a real local model.
- The Tally XML has been checked against the included schema but not imported into Tally.
- One document is treated as one invoice. Scanned PDFs may have at most 5 pages.
- OCR reads English text only.
- The rules do not check whether a GST rate is the right one for an HSN code.
- Tested on macOS only.
