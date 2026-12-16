import { useEffect, useState } from 'react';
import { createExport, exportFileUrl, getExports, getRegister, registerCsvUrl } from '../api.js';
import { formatDate, formatMonth, formatRupees } from '../format.js';

const AMOUNTS = [
  ['taxablePaise', 'Taxable value'],
  ['cgstPaise', 'CGST'],
  ['sgstPaise', 'SGST'],
  ['igstPaise', 'IGST'],
  ['roundOffPaise', 'Round off'],
  ['totalPaise', 'Total'],
];

export default function Exports({ client }) {
  const [batches, setBatches] = useState(null);
  const [register, setRegister] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const loadRegister = (month) => getRegister(client.id, month).then(setRegister);
  const load = () => Promise.all([getExports(client.id).then(setBatches), loadRegister(register?.month)]);

  useEffect(() => {
    load().catch((e) => setError(e.message));
  }, []);

  async function handleExport() {
    setBusy(true);
    setError('');
    try {
      await createExport(client.id);
      await load();
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  }

  if (!batches || !register) {
    return error ? <p className="error" role="alert">{error}</p> : <p className="empty">Loading…</p>;
  }

  return (
    <>
      {error && <p className="error" role="alert">{error}</p>}

      <section className="panel">
        <div className="panel-head">
          <h2>Ledger exports: {client.name}</h2>
          <button className="primary" disabled={busy || batches.waiting === 0} onClick={handleExport}>
            {batches.waiting === 0
              ? 'No approved invoices to export'
              : batches.waiting === 1
                ? 'Export 1 approved invoice'
                : `Export ${batches.waiting} approved invoices`}
          </button>
        </div>
        <p className="hint">
          An export takes every approved invoice that has not been exported before, so no invoice reaches the
          books twice. Each export can be downloaded again at any time as CSV or as Tally XML
          (in Tally: Import Data, then Vouchers).
        </p>
        {batches.exports.length === 0 ? (
          <p className="empty">
            Nothing has been exported for this client yet.
            {batches.waiting === 0 && ' Approve invoices in the inbox first.'}
          </p>
        ) : (
          <div className="table-scroll">
            <table className="grid">
              <thead>
                <tr><th>Export</th><th>Created</th><th className="number">Invoices</th><th className="number">Total (₹)</th><th>Download</th></tr>
              </thead>
              <tbody>
                {batches.exports.map((batch) => (
                  <tr key={batch.id}>
                    <td>#{batch.id}</td>
                    <td>{formatDate(batch.createdAt)}</td>
                    <td className="number">{batch.invoiceCount}</td>
                    <td className="number">{formatRupees(batch.totalPaise)}</td>
                    <td className="downloads">
                      <a href={exportFileUrl(batch.id, 'invoices.csv')} download>CSV</a>
                      <a href={exportFileUrl(batch.id, 'tally.xml')} download>Tally XML</a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel">
        <div className="panel-head">
          <h2>Monthly purchase register</h2>
          {register.month && (
            <>
              <label className="client-picker">
                Month
                <select value={register.month} onChange={(e) => loadRegister(e.target.value).catch((err) => setError(err.message))}>
                  {register.months.map((month) => <option key={month} value={month}>{formatMonth(month)}</option>)}
                </select>
              </label>
              <a className="button" href={registerCsvUrl(client.id, register.month)} download>Download CSV</a>
            </>
          )}
        </div>
        {!register.month ? (
          <p className="empty">The register lists approved and exported invoices by invoice month. None are approved yet.</p>
        ) : (
          <div className="table-scroll">
            <table className="grid">
              <thead>
                <tr>
                  <th>Date</th><th>Invoice number</th><th>Supplier</th><th>Supplier GSTIN</th>
                  {AMOUNTS.map(([name, label]) => <th key={name} className="number">{label}</th>)}
                </tr>
              </thead>
              <tbody>
                {register.invoices.map((invoice) => (
                  <tr key={invoice.documentId}>
                    <td>{formatDate(invoice.invoiceDate)}</td>
                    <td><a href={`#/review/${invoice.documentId}`}>{invoice.invoiceNumber}</a></td>
                    <td>{invoice.supplierName}</td>
                    <td>{invoice.supplierGstin}</td>
                    {AMOUNTS.map(([name]) => <td key={name} className="number">{formatRupees(invoice[name])}</td>)}
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th colSpan={4}>Total ({register.invoices.length} {register.invoices.length === 1 ? 'invoice' : 'invoices'})</th>
                  {AMOUNTS.map(([name]) => <td key={name} className="number">{formatRupees(register.totals[name])}</td>)}
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
