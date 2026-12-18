export function formatRupees(paise) {
  if (paise === null || paise === undefined) return '—';
  return (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** "2026-06-19" becomes "19 Jun 2026". */
export function formatDate(isoDate) {
  if (!isoDate) return '—';
  const date = new Date(`${isoDate.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(date.getTime())) return isoDate;
  return date.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
}

/** "2026-06" becomes "June 2026". */
export function formatMonth(month) {
  return new Date(`${month}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
}

// In the order a document moves through them.
export const STATUSES = ['uploaded', 'failed', 'needs_review', 'extracted', 'approved', 'exported', 'rejected'];

export const STATUS_LABELS = {
  uploaded: 'Waiting to be read',
  failed: 'Failed',
  needs_review: 'Needs review',
  extracted: 'Passed checks',
  approved: 'Approved',
  exported: 'Exported',
  rejected: 'Rejected',
};

export const FIELD_LABELS = {
  supplierName: 'Supplier',
  supplierGstin: 'Supplier GSTIN',
  buyerGstin: 'Buyer GSTIN',
  invoiceNumber: 'Invoice number',
  invoiceDate: 'Invoice date',
  placeOfSupply: 'Place of supply',
  taxablePaise: 'Taxable value',
  cgstPaise: 'CGST',
  sgstPaise: 'SGST',
  igstPaise: 'IGST',
  roundOffPaise: 'Round off',
  totalPaise: 'Invoice total',
  status: 'Status',
};

export const LINE_FIELD_LABELS = {
  description: 'description',
  hsnCode: 'HSN',
  quantity: 'quantity',
  unitPricePaise: 'rate',
  taxRate: 'GST %',
  taxablePaise: 'amount',
};
