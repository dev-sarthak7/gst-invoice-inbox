import { gstinCheckDigit, hasGstinFormat, hasValidCheckDigit } from './gstin.js';
import { STATES, stateLabel } from './states.js';

// GST replaced the earlier indirect taxes on this date; no GST invoice can be older.
const GST_START_DATE = '2017-07-01';
// Suppliers round tax per line or per invoice, so calculated and printed tax can differ slightly.
const TAX_TOLERANCE_PAISE = 100;
// An invoice total is rounded to the nearest rupee, so the adjustment is at most 50 paise.
const MAX_ROUND_OFF_PAISE = 50;
// Below this OCR confidence, misread characters are likely even when every rule passes.
const MIN_OCR_CONFIDENCE = 75;

// Failed checks a reviewer cannot overrule: without these values the ledger entry
// cannot be built or would not balance.
export const BLOCKING_RULES = ['missing_field', 'invoice_total'];

const rupees = (paise) =>
  `₹${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const REQUIRED_FIELDS = [
  ['supplierName', 'Supplier name'],
  ['supplierGstin', 'Supplier GSTIN'],
  ['buyerGstin', 'Buyer GSTIN'],
  ['invoiceNumber', 'Invoice number'],
  ['invoiceDate', 'Invoice date'],
  ['placeOfSupply', 'Place of supply'],
  ['taxablePaise', 'Taxable value'],
  ['totalPaise', 'Invoice total'],
];

function checkRequiredFields({ invoice }) {
  return REQUIRED_FIELDS.filter(([field]) => invoice[field] === null || invoice[field] === '').map(
    ([field, label]) => ({
      ruleCode: 'missing_field',
      field,
      message: `${label} was not found on the document. Enter it from the document.`,
    }),
  );
}

function checkGstin(field, label, gstin) {
  if (!gstin) return [];
  if (!hasGstinFormat(gstin)) {
    const reason =
      gstin.length !== 15
        ? `it has ${gstin.length} characters instead of 15`
        : 'it should be a 2-digit state code, a 10-character PAN, an entity number, the letter Z and a check character';
    return [
      { ruleCode: 'gstin_format', field, message: `${label} ${gstin} is not a valid GSTIN: ${reason}.` },
    ];
  }
  if (!STATES[gstin.slice(0, 2)]) {
    return [
      {
        ruleCode: 'gstin_format',
        field,
        message: `${label} ${gstin} starts with ${gstin.slice(0, 2)}, which is not a GST state code.`,
      },
    ];
  }
  if (!hasValidCheckDigit(gstin)) {
    const expected = gstinCheckDigit(gstin.slice(0, 14));
    return [
      {
        ruleCode: 'gstin_checksum',
        field,
        message:
          `${label} ${gstin} fails the checksum: for these first 14 characters the last character ` +
          `should be ${expected}, not ${gstin[14]}. At least one character is wrong.`,
      },
    ];
  }
  return [];
}

function checkGstins({ invoice }) {
  return [
    ...checkGstin('supplierGstin', 'Supplier GSTIN', invoice.supplierGstin),
    ...checkGstin('buyerGstin', 'Buyer GSTIN', invoice.buyerGstin),
  ];
}

function checkBuyerIsClient({ invoice, client }) {
  if (!invoice.buyerGstin || invoice.buyerGstin === client.gstin) return [];
  return [
    {
      ruleCode: 'buyer_not_client',
      field: 'buyerGstin',
      message:
        `The invoice is billed to GSTIN ${invoice.buyerGstin}, but ${client.name} is registered as ` +
        `${client.gstin}. The invoice may belong to another client.`,
    },
  ];
}

function checkInvoiceDate({ invoice, today }) {
  const date = invoice.invoiceDate;
  if (!date) return [];
  const finding = (message) => [{ ruleCode: 'invoice_date', field: 'invoiceDate', message }];
  const parsed = new Date(`${date}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== date) {
    return finding(`Invoice date ${date} is not a real date.`);
  }
  if (date > today) return finding(`Invoice date ${date} is in the future.`);
  if (date < GST_START_DATE) return finding(`Invoice date ${date} is before GST began on 1 July 2017.`);
  return [];
}

function checkPlaceOfSupply({ invoice }) {
  const place = invoice.placeOfSupply;
  if (!place) return [];
  if (!STATES[place]) {
    return [
      {
        ruleCode: 'place_of_supply',
        field: 'placeOfSupply',
        message: `Place of supply ${place} is not a GST state code. Enter the 2-digit code, for example 27 for Maharashtra.`,
      },
    ];
  }
  const buyerState = invoice.buyerGstin?.slice(0, 2);
  if (STATES[buyerState] && buyerState !== place) {
    return [
      {
        ruleCode: 'place_of_supply',
        field: 'placeOfSupply',
        message:
          `Place of supply is ${stateLabel(place)}, but the buyer GSTIN is registered in ` +
          `${stateLabel(buyerState)}. Input tax credit is normally available only when these match.`,
      },
    ];
  }
  return [];
}

// Intra-state supplies carry CGST and SGST in equal amounts; inter-state supplies carry IGST only.
function checkTaxType({ invoice }) {
  const cgst = invoice.cgstPaise ?? 0;
  const sgst = invoice.sgstPaise ?? 0;
  const igst = invoice.igstPaise ?? 0;
  const supplierState = invoice.supplierGstin?.slice(0, 2);
  const place = invoice.placeOfSupply;
  const findings = [];

  if (STATES[supplierState] && STATES[place]) {
    if (supplierState === place && igst > 0) {
      findings.push({
        ruleCode: 'tax_type',
        field: 'igstPaise',
        message:
          `The supplier and the place of supply are both in ${stateLabel(place)}, so this is an ` +
          `intra-state supply and should carry CGST and SGST. The invoice charges IGST of ${rupees(igst)}.`,
      });
    }
    if (supplierState !== place && (cgst > 0 || sgst > 0)) {
      findings.push({
        ruleCode: 'tax_type',
        field: 'cgstPaise',
        message:
          `The supplier is in ${stateLabel(supplierState)} and the place of supply is ${stateLabel(place)}, ` +
          `so this is an inter-state supply and should carry IGST only. The invoice charges CGST of ` +
          `${rupees(cgst)} and SGST of ${rupees(sgst)}.`,
      });
    }
  } else if (igst > 0 && (cgst > 0 || sgst > 0)) {
    findings.push({
      ruleCode: 'tax_type',
      field: 'igstPaise',
      message: 'The invoice charges IGST together with CGST or SGST. A supply carries either IGST, or CGST and SGST.',
    });
  }

  if (cgst !== sgst) {
    findings.push({
      ruleCode: 'cgst_sgst_unequal',
      field: 'sgstPaise',
      message: `CGST is ${rupees(cgst)} and SGST is ${rupees(sgst)}. They are charged at the same rate, so they must be equal.`,
    });
  }
  return findings;
}

function checkLines({ invoice, lines }) {
  const findings = [];
  for (const [index, line] of lines.entries()) {
    if (line.quantity === null || line.unitPricePaise === null || line.taxablePaise === null) continue;
    const expected = Math.round(line.quantity * line.unitPricePaise);
    // A unit price printed to two decimals can be off by half a paisa per unit.
    const tolerance = Math.max(1, Math.ceil(line.quantity * 0.5));
    if (Math.abs(expected - line.taxablePaise) > tolerance) {
      findings.push({
        ruleCode: 'line_amount',
        field: 'lines',
        message:
          `Line ${index + 1} (${line.description ?? 'no description'}): ${line.quantity} × ` +
          `${rupees(line.unitPricePaise)} is ${rupees(expected)}, but the line amount is ${rupees(line.taxablePaise)}.`,
      });
    }
  }

  const complete = lines.length > 0 && lines.every((line) => line.taxablePaise !== null);
  if (complete && invoice.taxablePaise !== null) {
    const sum = lines.reduce((total, line) => total + line.taxablePaise, 0);
    if (sum !== invoice.taxablePaise) {
      findings.push({
        ruleCode: 'lines_total',
        field: 'taxablePaise',
        message: `The line amounts add up to ${rupees(sum)}, but the taxable value is ${rupees(invoice.taxablePaise)}.`,
      });
    }
  }
  return findings;
}

function checkTaxAmount({ invoice, lines }) {
  const complete = lines.length > 0 && lines.every((line) => line.taxablePaise !== null && line.taxRate !== null);
  if (!complete) return [];
  const expected = Math.round(lines.reduce((total, line) => total + (line.taxablePaise * line.taxRate) / 100, 0));
  const charged = (invoice.cgstPaise ?? 0) + (invoice.sgstPaise ?? 0) + (invoice.igstPaise ?? 0);
  if (Math.abs(expected - charged) <= TAX_TOLERANCE_PAISE) return [];
  return [
    {
      ruleCode: 'tax_amount',
      field: charged > 0 && (invoice.igstPaise ?? 0) === 0 ? 'cgstPaise' : 'igstPaise',
      message:
        `The GST rates on the lines give a tax of ${rupees(expected)}, but the invoice charges ` +
        `${rupees(charged)} in total. Differences up to ${rupees(TAX_TOLERANCE_PAISE)} are accepted as rounding.`,
    },
  ];
}

function checkTotal({ invoice }) {
  if (invoice.taxablePaise === null || invoice.totalPaise === null) return [];
  const beforeRounding =
    invoice.taxablePaise + (invoice.cgstPaise ?? 0) + (invoice.sgstPaise ?? 0) + (invoice.igstPaise ?? 0);
  const expected = beforeRounding + (invoice.roundOffPaise ?? 0);
  const difference = invoice.totalPaise - expected;
  // When no round-off line is printed, the total may still have been rounded to a rupee.
  const unprintedRounding = invoice.roundOffPaise === null && Math.abs(difference) <= MAX_ROUND_OFF_PAISE;
  if (difference === 0 || unprintedRounding) return [];
  return [
    {
      ruleCode: 'invoice_total',
      field: 'totalPaise',
      message:
        `Taxable value plus tax${invoice.roundOffPaise ? ' and round off' : ''} comes to ${rupees(expected)}, ` +
        `but the invoice total is ${rupees(invoice.totalPaise)}, a difference of ${rupees(Math.abs(difference))}.`,
    },
  ];
}

function checkRoundOff({ invoice }) {
  const roundOff = invoice.roundOffPaise ?? 0;
  if (Math.abs(roundOff) <= MAX_ROUND_OFF_PAISE) return [];
  return [
    {
      ruleCode: 'round_off',
      field: 'roundOffPaise',
      message:
        `Round off is ${rupees(roundOff)}. A total is rounded to the nearest rupee, so the round off ` +
        `cannot be more than ${rupees(MAX_ROUND_OFF_PAISE)} either way.`,
    },
  ];
}

function checkDuplicate({ invoice, duplicateOf }) {
  if (!duplicateOf) return [];
  return [
    {
      ruleCode: 'duplicate',
      field: 'invoiceNumber',
      message:
        `Invoice ${invoice.invoiceNumber} from supplier ${invoice.supplierGstin} is already in this ` +
        `client's inbox for the same financial year (${duplicateOf.documentName}, uploaded ${duplicateOf.uploadedAt}). ` +
        `Claiming it twice would double the input tax credit.`,
    },
  ];
}

function checkOcrConfidence({ document }) {
  const confidence = document.ocrConfidence;
  if (confidence === null || confidence >= MIN_OCR_CONFIDENCE) return [];
  return [
    {
      ruleCode: 'ocr_low_confidence',
      field: null,
      message: `This scan was hard to read (OCR confidence ${confidence}%). Check every field against the document.`,
    },
  ];
}

const RULES = [
  checkRequiredFields,
  checkGstins,
  checkBuyerIsClient,
  checkInvoiceDate,
  checkPlaceOfSupply,
  checkTaxType,
  checkLines,
  checkTaxAmount,
  checkTotal,
  checkRoundOff,
  checkDuplicate,
  checkOcrConfidence,
];

/**
 * Checks one invoice against every rule. It reads nothing from the database,
 * so the caller supplies everything the rules need.
 *
 * @param {object} context
 * @param {object} context.invoice     Header fields; amounts in paise, null when not found.
 * @param {object[]} context.lines     Line items.
 * @param {{ name: string, gstin: string }} context.client  The client whose inbox holds the invoice.
 * @param {{ ocrConfidence: number | null }} context.document
 * @param {{ documentName: string, uploadedAt: string } | null} context.duplicateOf
 *   An earlier document of the same client and financial year with this supplier and invoice number.
 * @param {string} context.today       YYYY-MM-DD.
 * @returns {{ ruleCode: string, field: string | null, message: string }[]} One entry per failed rule.
 */
export function validateInvoice(context) {
  return RULES.flatMap((rule) => rule(context));
}
