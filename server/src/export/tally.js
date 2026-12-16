import { STATES } from '../gst/states.js';

// Tally posts to ledgers by name, and the names differ between companies.
// Set these in server/.env to match the ledgers in the client's Tally company.
const LEDGERS = {
  purchase: process.env.TALLY_PURCHASE_LEDGER || 'Purchases',
  cgst: process.env.TALLY_CGST_LEDGER || 'Input CGST',
  sgst: process.env.TALLY_SGST_LEDGER || 'Input SGST',
  igst: process.env.TALLY_IGST_LEDGER || 'Input IGST',
  roundOff: process.env.TALLY_ROUND_OFF_LEDGER || 'Round Off',
};

const escapeXml = (value) =>
  String(value ?? '')
    // Removes characters that XML 1.0 does not allow at all, which OCR can produce.
    .replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

const rupees = (paise) => (paise / 100).toFixed(2);

// Tally writes a debit as a negative amount marked "deemed positive", and a credit as a positive amount.
const ledgerEntry = (name, paise, { isParty = false } = {}) => {
  const isDebit = paise < 0;
  return `
          <ALLLEDGERENTRIES.LIST>
            <LEDGERNAME>${escapeXml(name)}</LEDGERNAME>
            <ISDEEMEDPOSITIVE>${isDebit ? 'Yes' : 'No'}</ISDEEMEDPOSITIVE>
            <ISPARTYLEDGER>${isParty ? 'Yes' : 'No'}</ISPARTYLEDGER>
            <AMOUNT>${rupees(paise)}</AMOUNT>
          </ALLLEDGERENTRIES.LIST>`;
};

function voucher(invoice) {
  const date = invoice.invoiceDate.replaceAll('-', '');
  // The supplier is credited with the total; purchases, input tax and round off are debited.
  const debits = [
    [LEDGERS.purchase, invoice.taxablePaise],
    [LEDGERS.cgst, invoice.cgstPaise],
    [LEDGERS.sgst, invoice.sgstPaise],
    [LEDGERS.igst, invoice.igstPaise],
    [LEDGERS.roundOff, invoice.roundOffPaise],
  ].filter(([, paise]) => paise !== 0);

  return `
      <TALLYMESSAGE xmlns:UDF="TallyUDF">
        <VOUCHER VCHTYPE="Purchase" ACTION="Create" OBJVIEW="Accounting Voucher View">
          <DATE>${date}</DATE>
          <VOUCHERTYPENAME>Purchase</VOUCHERTYPENAME>
          <REFERENCE>${escapeXml(invoice.invoiceNumber)}</REFERENCE>
          <REFERENCEDATE>${date}</REFERENCEDATE>
          <PARTYLEDGERNAME>${escapeXml(invoice.supplierName)}</PARTYLEDGERNAME>
          <PARTYGSTIN>${escapeXml(invoice.supplierGstin)}</PARTYGSTIN>
          <PLACEOFSUPPLY>${escapeXml(STATES[invoice.placeOfSupply] ?? '')}</PLACEOFSUPPLY>
          <NARRATION>${escapeXml(`Purchase invoice ${invoice.invoiceNumber} (${invoice.documentName})`)}</NARRATION>${ledgerEntry(
            invoice.supplierName,
            invoice.totalPaise,
            { isParty: true },
          )}${debits.map(([name, paise]) => ledgerEntry(name, -paise)).join('')}
        </VOUCHER>
      </TALLYMESSAGE>`;
}

/**
 * Purchase vouchers in Tally's XML import format (Import Data > Vouchers).
 * The supplier ledgers and the ledgers named above must already exist in the company.
 * @param {string} companyName  The client's company name in Tally.
 */
export function tallyXml(companyName, invoices) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<ENVELOPE>
  <HEADER>
    <TALLYREQUEST>Import Data</TALLYREQUEST>
  </HEADER>
  <BODY>
    <IMPORTDATA>
      <REQUESTDESC>
        <REPORTNAME>Vouchers</REPORTNAME>
        <STATICVARIABLES>
          <SVCURRENTCOMPANY>${escapeXml(companyName)}</SVCURRENTCOMPANY>
        </STATICVARIABLES>
      </REQUESTDESC>
      <REQUESTDATA>${invoices.map(voucher).join('')}
      </REQUESTDATA>
    </IMPORTDATA>
  </BODY>
</ENVELOPE>
`;
}
