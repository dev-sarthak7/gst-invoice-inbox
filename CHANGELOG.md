# Changelog

All notable changes to GST Invoice Inbox are listed here, newest first.

## 1.0.0 (2026-12-18)

First release.

### Added

- **Multi-client workspace.** Clients, financial years (April to March) and an inbox per
  client. Upload one or many PDF, JPEG or PNG files, or drop them into a watched folder
  with one sub-folder per client GSTIN.
- **Extraction.** Text PDFs are parsed directly; scans and photos are read by Tesseract OCR.
  A language model structures the text under a strict schema: the Gemini API, or a local
  model through Ollama. GSTINs misread by OCR are repaired only where a character is
  impossible in its position and the check digit then matches.
- **Background reading.** Documents are read by a queue on the server. It survives restarts,
  retries a busy model service, and rests and resumes by itself when a key's quota is used up.
- **Validation.** GSTIN format, state code and checksum; buyer GSTIN against the client;
  place of supply; IGST versus CGST and SGST; equal CGST and SGST; line amounts; line sum;
  tax against line rates; invoice total; round off; invoice date; missing fields; low OCR
  confidence; and duplicates of a supplier's invoice number within a client's financial year.
  Every failed rule has a specific message.
- **Review.** The document beside its fields, failed rules under the fields they concern,
  editable header fields and line items, re-validation on save, approve, reject and reopen,
  and a warning before unsaved corrections are lost.
- **Exports.** Numbered export batches as CSV and as Tally XML purchase vouchers, with a
  schema for the voucher format and configurable ledger names; a monthly purchase register
  on screen and as CSV.
- **Dashboard.** Document counts per client and stage, and a notice when documents cannot
  be read.
- **Security.** Sign-in per staff member with hashed passwords, 12-hour sessions and a lock
  after five wrong passwords; staff see only the clients assigned to them; uploads are
  checked by content, size and readability; a change history records who changed which
  field.
- **Administration.** Add clients and users and change a user's role, clients and password
  in the app; `npm run add-user` creates the first administrator.
- **Installation.** `npm run setup` installs, builds and loads three sample clients, three
  sample sign-ins and 150 synthetic sample invoices with planted errors.
- **Quality.** 66 automated tests covering each GST rule, the planted errors in the sample
  set, duplicates, edits and the change history, approval rules, exports, sign-in and
  per-client access; a field-level extraction accuracy report.

### Known limitations

- The accuracy report covers 15 of the 150 sample documents, read with the Gemini API; the
  free tier's daily limit stopped the run. Only those 15 samples show extracted fields
  directly after installation.
- The Ollama option has not been run against a real local model.
- The Tally XML has been checked against the included schema but not imported into Tally.
- Tested on macOS only. OCR reads English only. One document is treated as one invoice.
