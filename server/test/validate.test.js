import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateInvoice } from '../src/gst/validate.js';

const client = { name: 'Orange City Traders', gstin: '27AOGCL6887Z1Z2' };

// An inter-state purchase that passes every rule: Madhya Pradesh supplier, Maharashtra buyer.
const cleanInvoice = {
  supplierGstin: '23YWWCY6385E1ZR',
  buyerGstin: client.gstin,
  invoiceNumber: 'MAL/26-27/1000',
  invoiceDate: '2026-06-19',
  placeOfSupply: '27',
  taxablePaise: 1000000,
  cgstPaise: 0,
  sgstPaise: 0,
  igstPaise: 180000,
  roundOffPaise: 0,
  totalPaise: 1180000,
};
const cleanLines = [
  { description: 'USB keyboard', quantity: 20, unitPricePaise: 50000, taxRate: 18, taxablePaise: 1000000 },
];

function check({ invoice = {}, lines = cleanLines, ...context } = {}) {
  return validateInvoice({
    invoice: { ...cleanInvoice, ...invoice },
    lines,
    client,
    document: { ocrConfidence: null },
    duplicateOf: null,
    today: '2026-12-31',
    ...context,
  });
}

/** Asserts that exactly one rule failed and returns its message. */
function onlyFinding(findings, ruleCode, field) {
  assert.deepEqual(findings.map((f) => f.ruleCode), [ruleCode]);
  assert.equal(findings[0].field, field);
  return findings[0].message;
}

test('a correct inter-state invoice passes every rule', () => {
  assert.deepEqual(check(), []);
});

test('a correct intra-state invoice passes every rule', () => {
  const findings = check({
    invoice: { supplierGstin: '27NPMCX8010L1ZM', cgstPaise: 90000, sgstPaise: 90000, igstPaise: 0 },
  });
  assert.deepEqual(findings, []);
});

test('missing_field: names each required field that was not found', () => {
  const findings = check({ invoice: { invoiceNumber: null, invoiceDate: null } });
  assert.deepEqual(findings.map((f) => [f.ruleCode, f.field]), [
    ['missing_field', 'invoiceNumber'],
    ['missing_field', 'invoiceDate'],
  ]);
  assert.match(findings[0].message, /Invoice number was not found/);
});

test('gstin_format: wrong length', () => {
  const message = onlyFinding(check({ invoice: { supplierGstin: '23YWWCY6385E1Z' } }), 'gstin_format', 'supplierGstin');
  assert.match(message, /14 characters instead of 15/);
});

test('gstin_format: unknown state code', () => {
  const findings = check({ invoice: { supplierGstin: '99YWWCY6385E1ZR' } });
  assert.equal(findings[0].ruleCode, 'gstin_format');
  assert.match(findings[0].message, /99, which is not a GST state code/);
});

test('gstin_checksum: says which character was expected', () => {
  const message = onlyFinding(check({ invoice: { supplierGstin: '23YWWCY6385E1ZA' } }), 'gstin_checksum', 'supplierGstin');
  assert.match(message, /should be R, not A/);
});

test('buyer_not_client: invoice billed to another GSTIN', () => {
  const findings = check({ invoice: { buyerGstin: '27NPMCX8010L1ZM' } });
  const message = onlyFinding(findings, 'buyer_not_client', 'buyerGstin');
  assert.match(message, /Orange City Traders is registered as 27AOGCL6887Z1Z2/);
});

test('invoice_date: future, impossible and pre-GST dates', () => {
  assert.match(onlyFinding(check({ invoice: { invoiceDate: '2027-01-01' } }), 'invoice_date', 'invoiceDate'), /future/);
  assert.match(onlyFinding(check({ invoice: { invoiceDate: '2026-02-30' } }), 'invoice_date', 'invoiceDate'), /not a real date/);
  assert.match(onlyFinding(check({ invoice: { invoiceDate: '2017-06-30' } }), 'invoice_date', 'invoiceDate'), /before GST began/);
});

test('place_of_supply: not a state code', () => {
  const findings = check({ invoice: { placeOfSupply: '45' } });
  assert.equal(findings[0].ruleCode, 'place_of_supply');
  assert.match(findings[0].message, /45 is not a GST state code/);
});

test('place_of_supply: differs from the state in the buyer GSTIN', () => {
  // Karnataka place of supply keeps the supply inter-state, so only this rule fails.
  const message = onlyFinding(check({ invoice: { placeOfSupply: '29' } }), 'place_of_supply', 'placeOfSupply');
  assert.match(message, /Karnataka \(29\).*Maharashtra \(27\)/);
});

test('tax_type: IGST charged on an intra-state supply', () => {
  const message = onlyFinding(check({ invoice: { supplierGstin: '27NPMCX8010L1ZM' } }), 'tax_type', 'igstPaise');
  assert.match(message, /intra-state supply and should carry CGST and SGST.*IGST of ₹1,800.00/);
});

test('tax_type: CGST and SGST charged on an inter-state supply', () => {
  const findings = check({ invoice: { cgstPaise: 90000, sgstPaise: 90000, igstPaise: 0 } });
  const message = onlyFinding(findings, 'tax_type', 'cgstPaise');
  assert.match(message, /Madhya Pradesh \(23\).*Maharashtra \(27\).*IGST only/);
});

test('tax_type: IGST with CGST when the states are unknown', () => {
  const findings = check({
    invoice: { supplierGstin: null, cgstPaise: 60000, sgstPaise: 60000, igstPaise: 60000 },
  });
  assert.ok(findings.some((f) => f.ruleCode === 'tax_type' && /either IGST, or CGST and SGST/.test(f.message)));
});

test('cgst_sgst_unequal: the two halves differ', () => {
  const findings = check({
    invoice: { supplierGstin: '27NPMCX8010L1ZM', cgstPaise: 90001, sgstPaise: 89999, igstPaise: 0 },
  });
  assert.match(onlyFinding(findings, 'cgst_sgst_unequal', 'sgstPaise'), /must be equal/);
});

test('line_amount: quantity times rate does not give the line amount', () => {
  const lines = [{ ...cleanLines[0], quantity: 19 }];
  const message = onlyFinding(check({ lines }), 'line_amount', 'lines');
  assert.match(message, /Line 1 \(USB keyboard\): 19 × ₹500.00 is ₹9,500.00, but the line amount is ₹10,000.00/);
});

test('line_amount: accepts a unit price rounded to two decimals', () => {
  // 3 units at 33.333... each are printed as 33.33 and 100.00.
  const lines = [{ ...cleanLines[0], quantity: 3, unitPricePaise: 3333, taxablePaise: 10000 }];
  const invoice = { taxablePaise: 10000, igstPaise: 1800, totalPaise: 11800 };
  assert.deepEqual(check({ invoice, lines }), []);
});

test('lines_total: lines do not add up to the taxable value', () => {
  const findings = check({ invoice: { taxablePaise: 1100000, igstPaise: 180000, totalPaise: 1280000 } });
  assert.match(onlyFinding(findings, 'lines_total', 'taxablePaise'), /add up to ₹10,000.00.*taxable value is ₹11,000.00/);
});

test('tax_amount: tax does not match the rates on the lines', () => {
  const findings = check({ invoice: { igstPaise: 120000, totalPaise: 1120000 } });
  assert.match(onlyFinding(findings, 'tax_amount', 'igstPaise'), /tax of ₹1,800.00.*charges ₹1,200.00/);
});

test('tax_amount: accepts a rounding difference of up to one rupee', () => {
  assert.deepEqual(check({ invoice: { igstPaise: 180100, totalPaise: 1180100 } }), []);
});

test('invoice_total: total differs from taxable value plus tax', () => {
  const message = onlyFinding(check({ invoice: { totalPaise: 1200000 } }), 'invoice_total', 'totalPaise');
  assert.match(message, /comes to ₹11,800.00, but the invoice total is ₹12,000.00, a difference of ₹200.00/);
});

test('invoice_total: accepts rounding to a rupee when no round off is printed', () => {
  const invoice = { igstPaise: 180040, roundOffPaise: null, totalPaise: 1180000 };
  assert.deepEqual(check({ invoice }), []);
});

test('round_off: more than 50 paise', () => {
  const findings = check({ invoice: { roundOffPaise: 500, totalPaise: 1180500 } });
  assert.match(onlyFinding(findings, 'round_off', 'roundOffPaise'), /Round off is ₹5.00/);
});

test('duplicate: names the earlier document', () => {
  const findings = check({ duplicateOf: { documentName: 'INV-001.pdf', uploadedAt: '2026-12-01' } });
  const message = onlyFinding(findings, 'duplicate', 'invoiceNumber');
  assert.match(message, /MAL\/26-27\/1000.*INV-001.pdf, uploaded 2026-12-01/);
});

test('ocr_low_confidence: flags a scan that was hard to read', () => {
  assert.deepEqual(check({ document: { ocrConfidence: 90 } }), []);
  const findings = check({ document: { ocrConfidence: 60 } });
  assert.match(onlyFinding(findings, 'ocr_low_confidence', null), /OCR confidence 60%/);
});
