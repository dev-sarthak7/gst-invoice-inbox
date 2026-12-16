import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addClient, addInvoice, statusOf } from './helpers.js';

const { getHistory } = await import('../src/audit.js');
const { getInvoiceByDocument } = await import('../src/invoices.js');
const { ConflictError, editSchema, saveEdit } = await import('../src/review/edit.js');
const { changeStatus } = await import('../src/review/status.js');

const client = addClient('Orange City Traders', '27AOGCL6887Z1Z2');

const edit = (documentId, body) => saveEdit(documentId, editSchema.parse(body), null);
const failedRules = (documentId) => getInvoiceByDocument(documentId).checks.map((check) => check.ruleCode);
const changes = (documentId) =>
  getHistory(documentId).map(({ field, oldValue, newValue }) => [field, oldValue, newValue]);

test('correcting a field clears its failed check and is written to the audit log', () => {
  const id = addInvoice(client, { invoiceNumber: 'A/1', supplierGstin: '23YWWCY6385E1ZA' });
  assert.deepEqual(failedRules(id), ['gstin_checksum']);

  edit(id, { invoice: { supplierGstin: ' 23ywwcy6385e1zr ' } });

  assert.deepEqual(failedRules(id), []);
  assert.equal(statusOf(id), 'extracted');
  assert.deepEqual(changes(id), [['supplierGstin', '23YWWCY6385E1ZA', '23YWWCY6385E1ZR']]);
});

test('an edit that breaks a rule sends the invoice to review, with amounts logged in rupees', () => {
  const id = addInvoice(client, { invoiceNumber: 'A/2' });
  edit(id, { invoice: { totalPaise: 1200000 } });

  assert.deepEqual(failedRules(id), ['invoice_total']);
  assert.equal(statusOf(id), 'needs_review');
  assert.deepEqual(changes(id), [['totalPaise', '11800.00', '12000.00']]);
});

test('saving a field with its existing value logs nothing', () => {
  const id = addInvoice(client, { invoiceNumber: 'A/3' });
  edit(id, { invoice: { supplierName: 'Malwa Paper House', totalPaise: 1180000 } });
  assert.deepEqual(changes(id), []);
});

test('changing the invoice date moves the invoice to the right financial year', () => {
  const id = addInvoice(client, { invoiceNumber: 'A/4' });
  const before = getInvoiceByDocument(id).invoice.financialYearId;
  edit(id, { invoice: { invoiceDate: '2026-03-15' } });
  assert.notEqual(getInvoiceByDocument(id).invoice.financialYearId, before);
});

test('lines can be changed, added and removed, each with an audit entry', () => {
  const id = addInvoice(client, { invoiceNumber: 'A/5' });
  const [line] = getInvoiceByDocument(id).lines;
  const added = { description: 'Cable', hsnCode: '8544', quantity: 1, unitPricePaise: 10000, taxRate: 18, taxablePaise: 10000 };

  edit(id, { lines: [{ ...line, quantity: 19 }, added] });
  assert.equal(getInvoiceByDocument(id).lines.length, 2);
  assert.deepEqual(changes(id), [
    ['Line 2 added', null, 'Cable | 8544 | 1 | 100.00 | 18 | 100.00'],
    ['lines.1.quantity', '20', '19'],
  ]);
  assert.ok(failedRules(id).includes('line_amount'));

  edit(id, { lines: [{ ...getInvoiceByDocument(id).lines[0], quantity: 20 }] });
  assert.equal(getInvoiceByDocument(id).lines.length, 1);
  assert.equal(changes(id)[1][0], 'Line 2 removed');
  assert.deepEqual(failedRules(id), []);
});

test('unknown fields and badly formed values are refused', () => {
  assert.equal(editSchema.safeParse({ invoice: { status: 'approved' } }).success, false);
  assert.equal(editSchema.safeParse({ invoice: { invoiceDate: '19-06-2026' } }).success, false);
  assert.equal(editSchema.safeParse({ invoice: { totalPaise: 118.5 } }).success, false);
});

test('a clean invoice is approved, logged, and then locked against edits', () => {
  const id = addInvoice(client, { invoiceNumber: 'A/6' });
  assert.equal(changeStatus(id, 'approve', null), 'approved');
  assert.deepEqual(changes(id), [['status', 'extracted', 'approved']]);
  assert.throws(() => edit(id, { invoice: { supplierName: 'Other' } }), ConflictError);
});

test('approving with failed checks needs the reviewer to accept them', () => {
  const id = addInvoice(client, { invoiceNumber: 'A/7', placeOfSupply: '29' });
  assert.deepEqual(failedRules(id), ['place_of_supply']);
  assert.throws(() => changeStatus(id, 'approve', null), /failed checks/);
  assert.equal(changeStatus(id, 'approve', null, { acceptFailedChecks: true }), 'approved');
});

test('a wrong total or a missing field cannot be approved at all', () => {
  const wrongTotal = addInvoice(client, { invoiceNumber: 'A/8', total: 12000 });
  assert.throws(() => changeStatus(wrongTotal, 'approve', null, { acceptFailedChecks: true }), /Correct this before approving/);
  const noDate = addInvoice(client, { invoiceNumber: 'A/9', invoiceDate: null });
  assert.throws(() => changeStatus(noDate, 'approve', null, { acceptFailedChecks: true }), /Invoice date was not found/);
});

test('rejecting and reopening return the invoice to the queue it came from', () => {
  const id = addInvoice(client, { invoiceNumber: 'A/10', placeOfSupply: '29' });
  assert.equal(changeStatus(id, 'reject', null), 'rejected');
  assert.throws(() => changeStatus(id, 'approve', null), ConflictError);
  assert.equal(changeStatus(id, 'reopen', null), 'needs_review');
});
