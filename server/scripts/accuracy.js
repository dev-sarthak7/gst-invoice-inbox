// Runs the 150 sample documents through the real extraction pipeline and compares the result
// with the true values in samples/invoices.json.
//
//   npm run accuracy             reads documents that have no stored result yet, then writes the report
//   npm run accuracy -- --fresh  reads every document again
//   npm run accuracy -- --report-only  writes the report from the stored results without reading anything
//
// Results are stored in samples/extractions.json, so an interrupted run continues where it stopped
// and "npm run setup" can load the samples without calling the model.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { extractionsFile, loadSamples, readExtractions, readSampleData, readSampleDocument } from './lib/samples.js';

// The comparison uses the product's own save and validation code on a throwaway database.
const storageDir = mkdtempSync(join(tmpdir(), 'gst-inbox-accuracy-'));
process.env.STORAGE_DIR = storageDir;
const { db } = await import('../src/db.js');
const { readDocumentText } = await import('../src/extraction/documentText.js');
const { MODEL_LABEL, PROVIDER, configurationProblem } = await import('../src/extraction/fields.js');
const { UploadError, ingestFile } = await import('../src/extraction/ingest.js');
const { stopOcr } = await import('../src/extraction/ocr.js');
const { QuotaError, extractWithPatience } = await import('../src/extraction/process.js');
const { saveInvoice } = await import('../src/extraction/save.js');
const { getInvoiceByDocument } = await import('../src/invoices.js');
const { validateDocument } = await import('../src/validation/run.js');

// A local model answers one request at a time.
const WORKERS = PROVIDER === 'ollama' ? 1 : 4;
const reportFile = fileURLToPath(new URL('../../docs/accuracy-report.md', import.meta.url));
const { invoices } = readSampleData();

async function readMissingDocuments() {
  const extractions = process.argv.includes('--fresh') ? {} : readExtractions();
  const todo = invoices.filter((invoice) => !extractions[invoice.id]);
  if (process.argv.includes('--report-only')) return todo.length;
  if (todo.length > 0 && configurationProblem()) throw new Error(configurationProblem());
  let failed = 0;

  async function worker() {
    for (let invoice = todo.shift(); invoice; invoice = todo.shift()) {
      const { name, buffer } = readSampleDocument(invoice.id);
      try {
        const read = await readDocumentText(buffer, name.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg');
        const fields = await extractWithPatience(read.text, read.source);
        extractions[invoice.id] = { model: MODEL_LABEL, source: read.source, ocrConfidence: read.ocrConfidence, fields };
        const sorted = Object.fromEntries(Object.entries(extractions).sort(([a], [b]) => a.localeCompare(b)));
        writeFileSync(extractionsFile, `${JSON.stringify(sorted, null, 1)}\n`);
        console.log(`${name} read (${todo.length} left)`);
      } catch (error) {
        failed++;
        if (error instanceof QuotaError) {
          // Every further request would be refused too, so stop and report on what has been read.
          failed += todo.length;
          todo.length = 0;
          console.error(error.message);
          continue;
        }
        console.error(`${name} failed: ${error.message.slice(0, 200)}`);
      }
    }
  }
  await Promise.all(Array.from({ length: WORKERS }, worker));
  await stopOcr();
  return failed;
}

// Header fields compared one by one. Amounts are compared in paise, so 1180 and 1180.00 are equal.
const FIELDS = [
  ['supplierName', 'Supplier name'],
  ['supplierGstin', 'Supplier GSTIN'],
  ['buyerGstin', 'Buyer GSTIN'],
  ['invoiceNumber', 'Invoice number'],
  ['invoiceDate', 'Invoice date'],
  ['placeOfSupply', 'Place of supply'],
  ['taxablePaise', 'Taxable value'],
  ['cgstPaise', 'CGST'],
  ['sgstPaise', 'SGST'],
  ['igstPaise', 'IGST'],
  ['roundOffPaise', 'Round off'],
  ['totalPaise', 'Invoice total'],
];
const LINE_FIELDS = ['description', 'hsnCode', 'quantity', 'unitPricePaise', 'taxRate', 'taxablePaise'];

const sameLines = (truth, extracted) =>
  truth.length === extracted.length &&
  truth.every((line, index) => LINE_FIELDS.every((name) => line[name] === extracted[index][name]));

// The rule that must fail for each kind of planted error.
const EXPECTED_RULE = {
  gstin_checksum: 'gstin_checksum',
  tax_split: 'tax_type',
  wrong_total: 'invoice_total',
  duplicate: 'duplicate',
};

function compare() {
  const rows = [];
  for (const truth of invoices) {
    const document = db.prepare('SELECT id, text_source AS source FROM documents WHERE original_name LIKE ?').get(`${truth.id}.%`);
    const extracted = document && getInvoiceByDocument(document.id);
    if (!extracted) continue;
    rows.push({
      truth,
      source: document.source,
      correct: Object.fromEntries([
        ...FIELDS.map(([name]) => [name, extracted.invoice[name] === truth[name]]),
        ['lines', sameLines(truth.lines, extracted.lines)],
      ]),
      ruleCodes: extracted.checks.map((check) => check.ruleCode),
    });
  }
  return rows;
}

const percent = (part, whole) => (whole === 0 ? '—' : `${((100 * part) / whole).toFixed(1)}%`);

function writeReport(rows, failed) {
  const groups = [
    ['All documents', rows],
    ['Text PDFs', rows.filter((row) => row.source === 'pdf_text')],
    ['Photos (OCR)', rows.filter((row) => row.source === 'ocr')],
  ];
  const score = (group, name) => {
    const right = group.filter((row) => row.correct[name]).length;
    return `${right}/${group.length} (${percent(right, group.length)})`;
  };
  const fieldRows = [...FIELDS, ['lines', 'Line items (every value of every line)']].map(
    ([name, label]) => `| ${label} | ${groups.map(([, group]) => score(group, name)).join(' | ')} |`,
  );
  const allCorrect = (group) => group.filter((row) => Object.values(row.correct).every(Boolean)).length;

  const errorRows = Object.entries(EXPECTED_RULE).map(([planted, rule]) => {
    const group = rows.filter((row) => row.truth.plantedError === planted);
    const flagged = group.filter((row) => row.ruleCodes.includes(rule));
    const missed = group.filter((row) => !row.ruleCodes.includes(rule)).map((row) => row.truth.id);
    return `| ${planted} | \`${rule}\` | ${flagged.length}/${group.length} | ${missed.join(', ') || '—'} |`;
  });

  const clean = rows.filter((row) => !row.truth.plantedError);
  const falseFlags = clean.filter((row) => row.ruleCodes.length > 0);
  const wrongFields = rows
    .filter((row) => Object.values(row.correct).some((ok) => !ok))
    .map((row) => {
      const names = Object.entries(row.correct).filter(([, ok]) => !ok).map(([name]) => name);
      return `| ${row.truth.id} | ${row.source === 'ocr' ? 'photo' : 'PDF'} | ${names.join(', ')} | ${row.ruleCodes.join(', ') || 'none'} |`;
    });

  const report = `# Extraction accuracy report

Generated by \`npm run accuracy\` (in \`server/\`) on ${new Date().toISOString().slice(0, 10)}
with the model \`${MODEL_LABEL}\`.

The 150 sample documents were read by the same pipeline the product uses (PDF text or
Tesseract OCR, then the model with a strict schema, then the OCR GSTIN repair). Each
extracted value was compared with the true value in \`server/samples/invoices.json\`.
A field counts as correct only if it matches exactly; amounts are compared in paise.

Documents compared: **${rows.length} of ${invoices.length}**${failed > 0 ? ` (${failed} have not been read yet; run the command again to finish them)` : ''}.

## Field-level accuracy

| Field | ${groups.map(([label, group]) => `${label} (${group.length})`).join(' | ')} |
| --- | --- | --- | --- |
${fieldRows.join('\n')}
| **Every field correct** | ${groups.map(([, group]) => `${allCorrect(group)}/${group.length} (${percent(allCorrect(group), group.length)})`).join(' | ')} |

## Planted errors

Each planted error must be reported by its rule after extraction, not only on the true values.

| Planted error | Rule that must fail | Flagged | Missed |
| --- | --- | --- | --- |
${errorRows.join('\n')}

Clean invoices sent to review although nothing is wrong with them: **${falseFlags.length} of ${clean.length}**${
    falseFlags.length > 0 ? ` (${falseFlags.map((row) => `${row.truth.id}: ${row.ruleCodes.join(', ')}`).join('; ')})` : ''
  }.${falseFlags.length > 0 ? ' These are caused by misread fields, listed below; a reviewer corrects them on the review screen.' : ''}

## Documents with a wrong field

${wrongFields.length === 0 ? 'None.' : `| Document | Type | Wrong fields | Failed checks |\n| --- | --- | --- | --- |\n${wrongFields.join('\n')}`}
`;
  writeFileSync(reportFile, report);
}

let failed = 0;
try {
  failed = await readMissingDocuments();
  await loadSamples({ db, ingestFile, UploadError, saveInvoice, validateDocument });
  const rows = compare();
  writeReport(rows, failed);
  console.log(`Compared ${rows.length} documents. Report written to docs/accuracy-report.md`);
} finally {
  db.close();
  rmSync(storageDir, { recursive: true, force: true });
}
process.exitCode = failed > 0 ? 1 : 0;
