import { useEffect, useRef, useState } from 'react';
import { extractDocument, getClients, getDocument, getDocuments, uploadDocument } from './api.js';
import { STATUS_LABELS, formatRupees } from './format.js';

export default function App() {
  const [clients, setClients] = useState([]);
  const [clientId, setClientId] = useState(null);
  const [documents, setDocuments] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [detail, setDetail] = useState(null);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState('');
  const fileInput = useRef(null);

  useEffect(() => {
    getClients()
      .then((list) => {
        setClients(list);
        if (list.length > 0) setClientId(list[0].id);
      })
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    setSelectedId(null);
    setDetail(null);
    if (clientId) refreshDocuments();
  }, [clientId]);

  useEffect(() => {
    if (selectedId) getDocument(selectedId).then(setDetail).catch((e) => setError(e.message));
  }, [selectedId]);

  function refreshDocuments() {
    return getDocuments(clientId).then(setDocuments).catch((e) => setError(e.message));
  }

  // Files are read one at a time so that one bad file does not stop the rest.
  async function handleUpload(event) {
    const files = [...event.target.files];
    event.target.value = '';
    if (files.length === 0) return;
    setError('');
    const failures = [];
    let lastUploadedId = null;
    for (const [index, file] of files.entries()) {
      setProgress({ done: index, total: files.length });
      try {
        const uploaded = await uploadDocument(clientId, file);
        lastUploadedId = uploaded.id;
        await extractDocument(uploaded.id);
      } catch (e) {
        failures.push(`${file.name}: ${e.message}`);
      }
      await refreshDocuments();
    }
    setProgress(null);
    setError(failures.join('\n'));
    if (lastUploadedId) {
      setSelectedId(lastUploadedId);
      setDetail(await getDocument(lastUploadedId).catch(() => null));
    }
  }

  async function handleExtract(documentId) {
    setProgress({ done: 0, total: 1 });
    setError('');
    await extractDocument(documentId).catch((e) => setError(e.message));
    await refreshDocuments();
    setDetail(await getDocument(documentId).catch(() => null));
    setProgress(null);
  }

  return (
    <div className="app">
      <header>
        <h1>GST Invoice Inbox</h1>
        <label>
          Client
          <select value={clientId ?? ''} onChange={(e) => setClientId(Number(e.target.value))}>
            {clients.map((client) => (
              <option key={client.id} value={client.id}>{client.name}</option>
            ))}
          </select>
        </label>
        <button disabled={!clientId || progress !== null} onClick={() => fileInput.current.click()}>
          {progress && progress.total > 1 ? `Reading invoice ${progress.done + 1} of ${progress.total}…` : progress ? 'Reading invoice…' : 'Upload invoices'}
        </button>
        <input
          ref={fileInput}
          type="file"
          accept="application/pdf,image/jpeg,image/png"
          multiple
          hidden
          onChange={handleUpload}
        />
      </header>

      {error && <p className="error" role="alert">{error}</p>}

      <main>
        <section>
          <h2>Invoices</h2>
          {documents.length === 0 ? (
            <p className="empty">No invoices yet for this client. Upload PDFs, scans or photos (JPEG or PNG) to start.</p>
          ) : (
            <ul className="documents">
              {documents.map((doc) => (
                <li key={doc.id}>
                  <button className={doc.id === selectedId ? 'selected' : ''} onClick={() => setSelectedId(doc.id)}>
                    <strong>{doc.invoiceNumber || doc.name}</strong>
                    <span>{doc.supplier || 'Not extracted'}</span>
                    <span className={`status ${doc.status}`}>
                      {STATUS_LABELS[doc.status]}
                      {doc.failedChecks > 0 && ` · ${doc.failedChecks} failed ${doc.failedChecks === 1 ? 'check' : 'checks'}`}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section>
          <h2>Extracted fields</h2>
          {!detail ? (
            <p className="empty">Select an invoice to see its fields.</p>
          ) : !detail.invoice ? (
            <div className="empty">
              <p>{detail.error || 'No fields have been extracted from this document yet.'}</p>
              <button disabled={progress !== null} onClick={() => handleExtract(detail.id)}>
                {progress ? 'Reading invoice…' : 'Extract fields'}
              </button>
            </div>
          ) : (
            <>
              <Checks detail={detail} />
              <InvoiceFields invoice={detail.invoice} lines={detail.lines} />
            </>
          )}
        </section>
      </main>
    </div>
  );
}

function Checks({ detail }) {
  const { checks, textSource, ocrConfidence } = detail;
  return (
    <div className={checks.length > 0 ? 'checks failed' : 'checks passed'}>
      {checks.length === 0 ? (
        <p>All GST checks passed.</p>
      ) : (
        <>
          <p>
            {checks.length === 1 ? '1 check failed.' : `${checks.length} checks failed.`} Compare with the
            document before approving.
          </p>
          <ul>
            {checks.map((check) => (
              <li key={`${check.ruleCode}-${check.field}-${check.message}`}>{check.message}</li>
            ))}
          </ul>
        </>
      )}
      {textSource === 'ocr' && (
        <p className="source">Read from a scan by OCR (confidence {ocrConfidence}%).</p>
      )}
    </div>
  );
}

function InvoiceFields({ invoice, lines }) {
  const rows = [
    ['Supplier', invoice.supplierName],
    ['Supplier GSTIN', invoice.supplierGstin],
    ['Buyer GSTIN', invoice.buyerGstin],
    ['Invoice number', invoice.invoiceNumber],
    ['Invoice date', invoice.invoiceDate],
    ['Place of supply', invoice.placeOfSupply],
    ['Taxable value', formatRupees(invoice.taxablePaise)],
    ['CGST', formatRupees(invoice.cgstPaise)],
    ['SGST', formatRupees(invoice.sgstPaise)],
    ['IGST', formatRupees(invoice.igstPaise)],
    ['Round off', formatRupees(invoice.roundOffPaise)],
    ['Invoice total', formatRupees(invoice.totalPaise)],
  ];
  return (
    <>
      <dl>
        {rows.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value || '—'}</dd>
          </div>
        ))}
      </dl>
      <table>
        <thead>
          <tr><th>Description</th><th>HSN</th><th>Qty</th><th>Rate</th><th>GST %</th><th>Amount</th></tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <tr key={line.id}>
              <td>{line.description}</td>
              <td>{line.hsnCode}</td>
              <td>{line.quantity}</td>
              <td>{formatRupees(line.unitPricePaise)}</td>
              <td>{line.taxRate}</td>
              <td>{formatRupees(line.taxablePaise)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
