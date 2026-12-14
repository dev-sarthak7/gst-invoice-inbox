import { mkdirSync, writeFileSync } from 'node:fs';
import { gstinCheckDigit } from '../src/gst/gstin.js';

const TOTAL = 150;
const PER_ERROR = 10;

// Seeded random numbers, so every run produces the same data set.
let seed = 42;
const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const int = (min, max) => min + Math.floor(random() * (max - min + 1));
const pick = (list) => list[int(0, list.length - 1)];
const letters = (n) => Array.from({ length: n }, () => pick('ABCDEFGHIJKLMNOPQRSTUVWXYZ')).join('');

function makeGstin(stateCode) {
  const pan = `${letters(3)}C${letters(1)}${int(1000, 9999)}${letters(1)}`;
  const first14 = `${stateCode}${pan}1Z`;
  return first14 + gstinCheckDigit(first14);
}

const party = (name, stateCode) => ({ name, stateCode, gstin: makeGstin(stateCode) });

const clients = [
  party('Orange City Traders', '27'),
  party('Lakeview Hardware', '23'),
  party('Deccan Office Mart', '29'),
];

const suppliers = [
  party('Shree Ganesh Distributors', '27'),
  party('Vidarbha Steel Supply', '27'),
  party('Narmada Electricals', '23'),
  party('Malwa Paper House', '23'),
  party('Cauvery Tech Components', '29'),
  party('Sahyadri Packaging', '29'),
  party('Sabarmati Chemicals', '24'),
  party('Yamuna Stationers', '07'),
];

const catalogue = [
  { description: 'A4 copier paper (ream)', hsn: '4802', rate: 12, price: 24000 },
  { description: 'LED tube light 20W', hsn: '9405', rate: 18, price: 18500 },
  { description: 'MS angle 40mm (metre)', hsn: '7216', rate: 18, price: 21000 },
  { description: 'Corrugated box, large', hsn: '4819', rate: 12, price: 4200 },
  { description: 'USB keyboard', hsn: '8471', rate: 18, price: 45000 },
  { description: 'Cleaning liquid 5L', hsn: '3402', rate: 18, price: 39000 },
];

function makeInvoice(index) {
  const client = clients[index % clients.length];
  const supplier = pick(suppliers);
  const interState = supplier.stateCode !== client.stateCode;

  const lines = Array.from({ length: int(1, 4) }, () => {
    const item = pick(catalogue);
    const quantity = int(1, 20);
    return {
      description: item.description,
      hsnCode: item.hsn,
      quantity,
      unitPricePaise: item.price,
      taxRate: item.rate,
      taxablePaise: quantity * item.price,
    };
  });

  const taxable = lines.reduce((sum, l) => sum + l.taxablePaise, 0);
  const fullTax = lines.reduce((sum, l) => sum + Math.round((l.taxablePaise * l.taxRate) / 100), 0);
  const halfTax = lines.reduce((sum, l) => sum + Math.round((l.taxablePaise * l.taxRate) / 200), 0);
  const cgst = interState ? 0 : halfTax;
  const sgst = interState ? 0 : halfTax;
  const igst = interState ? fullTax : 0;
  const exact = taxable + cgst + sgst + igst;
  const total = Math.round(exact / 100) * 100;

  const date = new Date(Date.UTC(2026, 3, 1 + int(0, 250)));

  return {
    id: `INV-${String(index + 1).padStart(3, '0')}`,
    clientGstin: client.gstin,
    buyerName: client.name,
    supplierName: supplier.name,
    supplierGstin: supplier.gstin,
    buyerGstin: client.gstin,
    invoiceNumber: `${supplier.name.split(' ')[0].slice(0, 3).toUpperCase()}/26-27/${1000 + index}`,
    invoiceDate: date.toISOString().slice(0, 10),
    placeOfSupply: client.stateCode,
    lines,
    taxablePaise: taxable,
    cgstPaise: cgst,
    sgstPaise: sgst,
    igstPaise: igst,
    roundOffPaise: total - exact,
    totalPaise: total,
    plantedError: null,
  };
}

const invoices = Array.from({ length: TOTAL }, (_, i) => makeInvoice(i));

function breakChecksum(invoice) {
  const last = invoice.supplierGstin.at(-1);
  invoice.supplierGstin = invoice.supplierGstin.slice(0, 14) + (last === 'A' ? 'B' : 'A');
}

// Moves the tax to the wrong heads; the grand total stays correct.
function breakTaxSplit(invoice) {
  const tax = invoice.cgstPaise + invoice.sgstPaise + invoice.igstPaise;
  if (invoice.igstPaise > 0) {
    invoice.cgstPaise = Math.floor(tax / 2);
    invoice.sgstPaise = tax - invoice.cgstPaise;
    invoice.igstPaise = 0;
  } else {
    invoice.igstPaise = tax;
    invoice.cgstPaise = 0;
    invoice.sgstPaise = 0;
  }
}

function breakTotal(invoice) {
  invoice.totalPaise += int(10, 500) * 100;
}

// Invoices 1-110 stay clean; each block of 10 after that gets one kind of error.
const errorTypes = [
  ['gstin_checksum', breakChecksum],
  ['tax_split', breakTaxSplit],
  ['wrong_total', breakTotal],
];

let next = TOTAL - PER_ERROR * 4;
for (const [name, apply] of errorTypes) {
  for (let n = 0; n < PER_ERROR; n++, next++) {
    apply(invoices[next]);
    invoices[next].plantedError = name;
  }
}

// A duplicate repeats an earlier clean invoice of the same client.
for (let n = 0; n < PER_ERROR; n++, next++) {
  const original = invoices[n];
  invoices[next] = { ...structuredClone(original), id: invoices[next].id, plantedError: 'duplicate' };
}

const outDir = new URL('../samples/', import.meta.url);
mkdirSync(outDir, { recursive: true });
writeFileSync(new URL('invoices.json', outDir), JSON.stringify({ clients, invoices }, null, 2));
console.log(`Wrote ${invoices.length} invoices for ${clients.length} clients to samples/invoices.json`);
