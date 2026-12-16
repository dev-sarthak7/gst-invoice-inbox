export function formatRupees(paise) {
  if (paise === null || paise === undefined) return '—';
  return (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export const STATUS_LABELS = {
  uploaded: 'Uploaded',
  extracted: 'Passed checks',
  needs_review: 'Needs review',
  approved: 'Approved',
  exported: 'Exported',
  failed: 'Failed',
};
