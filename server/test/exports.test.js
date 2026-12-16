import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { validateXML } from 'xmllint-wasm';
import { addClient, addInvoice, statusOf } from './helpers.js';

const { invoicesCsv, registerCsv, sumInvoices } = await import('../src/export/csv.js');
const { createExport, getExportInvoices, getMonthInvoices, getRegisterMonths, listExports } = await import(
  '../src/export/data.js'
);
const { tallyXml } = await import('../src/export/tally.js');
const { changeStatus } = await import('../src/review/status.js');

const client = { name: 'Orange City Traders', gstin: '27AOGCL6887Z1Z2' };
client.id = addClient(client.name, client.gstin);

const approve = (overrides) => {
  const id = addInvoice(client.id, overrides);
  changeStatus(id, 'approve', null);
  return id;
};

// Three approved invoices: inter-state, intra-state with a round off, and one in another month.
const june1 = approve({ invoiceNumber: 'E/1' });
const june2 = approve({
  invoiceNumber: 'E/2',
  supplierName: '=Shree & Sons <Nagpur>, "Wholesale"',
  supplierGstin: '27NPMCX8010L1ZM',
  invoiceDate: '2026-06-30',
  taxableValue: 10000,
  cgst: 900.2,
  sgst: 900.2,
  igst: 0,
  roundOff: -0.4,
  total: 11800,
});
const july = approve({ invoiceNumber: 'E/3', invoiceDate: '2026-07-01' });
const notApproved = addInvoice(client.id, { invoiceNumber: 'E/4' });

test('the monthly register lists approved invoices of that month and its totals match them', () => {
  assert.deepEqual(getRegisterMonths(client.id), ['2026-07', '2026-06']);
  const invoices = getMonthInvoices(client.id, '2026-06');
  assert.deepEqual(invoices.map((invoice) => invoice.invoiceNumber), ['E/1', 'E/2']);

  assert.deepEqual(sumInvoices(invoices), {
    taxablePaise: 2000000,
    cgstPaise: 90020,
    sgstPaise: 90020,
    igstPaise: 180000,
    roundOffPaise: -40,
    totalPaise: 2360000,
  });

  const rows = registerCsv(client, '2026-06', invoices).trim().split('\r\n');
  assert.equal(rows.at(-1), 'Total (2 invoices),,,,,20000.00,900.20,900.20,1800.00,-0.40,23600.00');
});

test('creating an export takes every approved invoice and nothing else', () => {
  const exportId = createExport(client.id, null);
  assert.deepEqual(getExportInvoices(exportId).map((invoice) => invoice.documentId), [june1, june2, july]);
  assert.equal(statusOf(june1), 'exported');
  assert.equal(statusOf(notApproved), 'extracted');
  assert.deepEqual(listExports(client.id).map(({ invoiceCount, totalPaise }) => [invoiceCount, totalPaise]), [
    [3, 3540000],
  ]);
  assert.equal(createExport(client.id, null), null, 'nothing is left to export');
  assert.throws(() => changeStatus(june1, 'reopen', null), /cannot be changed/);
});

test('the CSV quotes awkward text and disarms spreadsheet formulas', () => {
  const [exported] = listExports(client.id);
  const rows = invoicesCsv(getExportInvoices(exported.id)).split('\r\n');
  assert.equal(rows[0], '﻿Document,Invoice date,Invoice number,Supplier,Supplier GSTIN,Place of supply,Taxable value,CGST,SGST,IGST,Round off,Invoice total');
  assert.match(rows[2], /,"'=Shree & Sons <Nagpur>, ""Wholesale""",27NPMCX8010L1ZM,Maharashtra \(27\),10000\.00,900\.20,900\.20,0\.00,-0\.40,11800\.00$/);
});

test('the Tally XML passes the schema check and every voucher balances', async () => {
  const [exported] = listExports(client.id);
  const xml = tallyXml(client.name, getExportInvoices(exported.id));

  const schema = readFileSync(new URL('../src/export/tally-vouchers.xsd', import.meta.url), 'utf8');
  const result = await validateXML({ xml: [{ fileName: 'export.xml', contents: xml }], schema: [schema] });
  assert.deepEqual(result.errors, []);

  const vouchers = xml.split('<VOUCHER ').slice(1);
  assert.equal(vouchers.length, 3);
  for (const voucher of vouchers) {
    const paise = [...voucher.matchAll(/<AMOUNT>(-?\d+)\.(\d\d)<\/AMOUNT>/g)].map(
      ([, whole, fraction]) => Number(whole) * 100 + (whole.startsWith('-') ? -1 : 1) * Number(fraction),
    );
    assert.equal(paise.reduce((sum, amount) => sum + amount, 0), 0, 'credits equal debits');
  }
  assert.match(vouchers[1], /<PARTYLEDGERNAME>=Shree &amp; Sons &lt;Nagpur&gt;, &quot;Wholesale&quot;<\/PARTYLEDGERNAME>/);
  assert.match(vouchers[1], /<LEDGERNAME>Round Off<\/LEDGERNAME>\s*<ISDEEMEDPOSITIVE>No<\/ISDEEMEDPOSITIVE>\s*<ISPARTYLEDGER>No<\/ISPARTYLEDGER>\s*<AMOUNT>0\.40<\/AMOUNT>/);
});
