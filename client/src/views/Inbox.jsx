import { useEffect, useRef, useState } from 'react';
import { goTo } from '../App.jsx';
import { getDocuments, retryFailed, uploadDocument } from '../api.js';
import { STATUSES, STATUS_LABELS, formatDate, formatRupees } from '../format.js';

export default function Inbox({ client, status }) {
  const [documents, setDocuments] = useState(null);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState('');
  const fileInput = useRef(null);
  const filter = STATUSES.includes(status) ? status : null;

  const refresh = () => getDocuments(client.id).then(setDocuments).catch((e) => setError(e.message));
  useEffect(() => {
    refresh();
  }, []);

  // While documents wait to be read in the background, look again every few seconds.
  const waiting = documents?.some((doc) => doc.status === 'uploaded') ?? false;
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = setInterval(refresh, 4000);
    return () => clearInterval(timer);
  }, [waiting]);

  // Files are sent one at a time so that one bad file does not stop the rest.
  // The server reads them in the background; this screen only has to hand them over.
  async function handleUpload(event) {
    const files = [...event.target.files];
    event.target.value = '';
    if (files.length === 0) return;
    setError('');
    const failures = [];
    for (const [index, file] of files.entries()) {
      setProgress({ done: index, total: files.length });
      await uploadDocument(client.id, file).catch((e) => failures.push(`${file.name}: ${e.message}`));
    }
    await refresh();
    setProgress(null);
    setError(failures.join('\n'));
  }

  const count = (value) => documents?.filter((doc) => doc.status === value).length ?? 0;
  const shown = documents?.filter((doc) => !filter || doc.status === filter) ?? [];

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>Inbox: {client.name}</h2>
        <button className="primary" disabled={progress !== null} onClick={() => fileInput.current.click()}>
          {progress ? `Uploading ${progress.done + 1} of ${progress.total}…` : 'Upload invoices'}
        </button>
        <input ref={fileInput} type="file" accept="application/pdf,image/jpeg,image/png" multiple hidden onChange={handleUpload} />
      </div>

      {error && <p className="error" role="alert">{error}</p>}

      <nav className="filters" aria-label="Filter by status">
        <a href="#/inbox" aria-current={!filter ? 'true' : undefined}>All <span>{documents?.length ?? 0}</span></a>
        {STATUSES.filter((value) => count(value) > 0 || value === filter).map((value) => (
          <a key={value} href={`#/inbox/${value}`} aria-current={filter === value ? 'true' : undefined}>
            {STATUS_LABELS[value]} <span>{count(value)}</span>
          </a>
        ))}
      </nav>

      {count('failed') > 0 && (
        <p className="hint">
          {count('failed') === 1 ? '1 document' : `${count('failed')} documents`} could not be read.{' '}
          <button className="link" onClick={() => retryFailed(client.id).then(refresh).catch((e) => setError(e.message))}>
            Read failed documents again
          </button>
        </p>
      )}

      {!documents ? (
        <p className="empty">Loading…</p>
      ) : documents.length === 0 ? (
        <p className="empty">No invoices yet for this client. Upload PDFs, scans or photos (JPEG or PNG) to start.</p>
      ) : shown.length === 0 ? (
        <p className="empty">No invoices are in this stage.</p>
      ) : (
        <div className="table-scroll">
          <table className="grid rows">
            <thead>
              <tr>
                <th>Invoice</th>
                <th>Supplier</th>
                <th>Invoice date</th>
                <th className="number">Total (₹)</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((doc) => (
                <tr key={doc.id} onClick={() => goTo(`review/${doc.id}`)}>
                  <td>
                    <a href={`#/review/${doc.id}`} onClick={(e) => e.stopPropagation()}>{doc.invoiceNumber || doc.name}</a>
                    {doc.invoiceNumber && <div className="sub">{doc.name}</div>}
                  </td>
                  <td>{doc.supplier || '—'}</td>
                  <td>{formatDate(doc.invoiceDate)}</td>
                  <td className="number">{formatRupees(doc.totalPaise)}</td>
                  <td>
                    <span className={`status ${doc.status}`}>{STATUS_LABELS[doc.status]}</span>
                    {doc.failedChecks > 0 && (
                      <div className="sub">{doc.failedChecks} failed {doc.failedChecks === 1 ? 'check' : 'checks'}</div>
                    )}
                    {doc.status === 'failed' && doc.error && <div className="sub">{doc.error}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
