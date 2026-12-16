import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addClient, addInvoice, statusOf } from './helpers.js';

const { getInvoiceByDocument } = await import('../src/invoices.js');

const orange = addClient('Orange City Traders', '27AOGCL6887Z1Z2');
const deccan = addClient('Deccan Office Mart', '29LAWCM8367U1ZE');

const failedRules = (documentId) => getInvoiceByDocument(documentId).checks.map((check) => check.ruleCode);

test('the first copy of an invoice is clean and stays out of the review queue', () => {
  const first = addInvoice(orange);
  assert.deepEqual(failedRules(first), []);
  assert.equal(statusOf(first), 'extracted');
});

test('a second copy in the same client and year is flagged and sent to review', () => {
  const second = addInvoice(orange);
  const { checks } = getInvoiceByDocument(second);
  assert.deepEqual(failedRules(second), ['duplicate']);
  assert.match(checks[0].message, /upload-1\.pdf/);
  assert.equal(statusOf(second), 'needs_review');
});

test('spacing and letter case in the invoice number do not hide a duplicate', () => {
  assert.deepEqual(failedRules(addInvoice(orange, { invoiceNumber: 'mal/26-27/10 00' })), ['duplicate']);
});

test('the same number from another supplier is not a duplicate', () => {
  assert.deepEqual(failedRules(addInvoice(orange, { supplierGstin: '23IKYCQ6472E1Z5' })), []);
});

test('the same number in another financial year is not a duplicate', () => {
  assert.deepEqual(failedRules(addInvoice(orange, { invoiceDate: '2026-03-31' })), []);
});

test("another client's copy is not reported as a duplicate", () => {
  // It fails only because the invoice is billed to Orange City Traders, not to this client.
  assert.deepEqual(failedRules(addInvoice(deccan)), ['buyer_not_client']);
});
