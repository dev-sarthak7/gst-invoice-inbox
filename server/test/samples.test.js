import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { validateInvoice } from '../src/gst/validate.js';

// Runs the rules on the true values behind the 150 sample documents (no OCR or model involved),
// so a failure here means a rule is wrong, not that a document was misread.
const { clients, invoices } = JSON.parse(
  readFileSync(new URL('../samples/invoices.json', import.meta.url), 'utf8'),
);

const EXPECTED_RULE = {
  gstin_checksum: 'gstin_checksum',
  tax_split: 'tax_type',
  wrong_total: 'invoice_total',
  duplicate: 'duplicate',
};

const seen = new Map();
const results = invoices.map((invoice) => {
  const key = `${invoice.clientGstin}|${invoice.supplierGstin}|${invoice.invoiceNumber}`;
  const earlier = seen.get(key);
  if (!earlier) seen.set(key, invoice.id);
  const findings = validateInvoice({
    invoice,
    lines: invoice.lines,
    client: clients.find((client) => client.gstin === invoice.clientGstin),
    document: { ocrConfidence: null },
    duplicateOf: earlier ? { documentName: earlier, uploadedAt: '2026-12-01' } : null,
    today: '2027-03-31',
  });
  return { invoice, ruleCodes: findings.map((finding) => finding.ruleCode) };
});

test('the 110 clean sample invoices pass every rule', () => {
  const flagged = results.filter(({ invoice, ruleCodes }) => !invoice.plantedError && ruleCodes.length > 0);
  assert.deepEqual(flagged.map(({ invoice, ruleCodes }) => [invoice.id, ruleCodes]), []);
});

for (const [plantedError, ruleCode] of Object.entries(EXPECTED_RULE)) {
  test(`every sample invoice with a planted ${plantedError} error fails ${ruleCode}`, () => {
    const planted = results.filter(({ invoice }) => invoice.plantedError === plantedError);
    assert.equal(planted.length, 10);
    const missed = planted.filter(({ ruleCodes }) => !ruleCodes.includes(ruleCode));
    assert.deepEqual(missed.map(({ invoice, ruleCodes }) => [invoice.id, ruleCodes]), []);
  });
}
