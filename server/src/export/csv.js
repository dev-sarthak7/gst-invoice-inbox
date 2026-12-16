import { stateLabel } from '../gst/states.js';

const rupees = (paise) => (paise / 100).toFixed(2);

// Spreadsheets run a cell that starts with one of these as a formula. Supplier names come from
// uploaded documents, so such a cell is written as plain text with a leading apostrophe.
// A plain number, such as a negative round off, is safe and stays a number.
const FORMULA_START = /^[=+\-@\t\r]/;
const PLAIN_NUMBER = /^-?\d+(\.\d+)?$/;

function cell(value) {
  let text = String(value ?? '');
  if (FORMULA_START.test(text) && !PLAIN_NUMBER.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

// The byte order mark makes Excel read the file as UTF-8; CRLF is the CSV line ending.
const toCsv = (rows) => `﻿${rows.map((row) => row.map(cell).join(',')).join('\r\n')}\r\n`;

const HEADINGS = [
  'Invoice date',
  'Invoice number',
  'Supplier',
  'Supplier GSTIN',
  'Place of supply',
  'Taxable value',
  'CGST',
  'SGST',
  'IGST',
  'Round off',
  'Invoice total',
];

const AMOUNTS = ['taxablePaise', 'cgstPaise', 'sgstPaise', 'igstPaise', 'roundOffPaise', 'totalPaise'];

const invoiceRow = (invoice) => [
  invoice.invoiceDate,
  invoice.invoiceNumber,
  invoice.supplierName,
  invoice.supplierGstin,
  stateLabel(invoice.placeOfSupply) ?? invoice.placeOfSupply,
  ...AMOUNTS.map((name) => rupees(invoice[name])),
];

/** Adds up the amount columns of a list of invoices. */
export function sumInvoices(invoices) {
  const totals = Object.fromEntries(AMOUNTS.map((name) => [name, 0]));
  for (const invoice of invoices) for (const name of AMOUNTS) totals[name] += invoice[name];
  return totals;
}

/** One row per invoice, for import into a ledger or a spreadsheet. */
export function invoicesCsv(invoices) {
  return toCsv([['Document', ...HEADINGS], ...invoices.map((invoice) => [invoice.documentName, ...invoiceRow(invoice)])]);
}

/** The purchase register for one month: a title block, one row per invoice and a totals row. */
export function registerCsv(client, month, invoices) {
  const totals = sumInvoices(invoices);
  return toCsv([
    ['Purchase register'],
    ['Client', client.name],
    ['GSTIN', client.gstin],
    ['Month', month],
    [],
    HEADINGS,
    ...invoices.map(invoiceRow),
    [`Total (${invoices.length} ${invoices.length === 1 ? 'invoice' : 'invoices'})`, '', '', '', '', ...AMOUNTS.map((name) => rupees(totals[name]))],
  ]);
}
