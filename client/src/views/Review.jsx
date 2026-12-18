import { useEffect, useState } from 'react';
import { goTo } from '../App.jsx';
import {
  approveDocument,
  extractDocument,
  fileUrl,
  getDocument,
  getDocuments,
  getHistory,
  getStates,
  rejectDocument,
  reopenDocument,
  saveInvoice,
} from '../api.js';
import { FIELD_LABELS, LINE_FIELD_LABELS, STATUS_LABELS, formatDate } from '../format.js';

const TEXT_FIELDS = ['supplierName', 'supplierGstin', 'buyerGstin', 'invoiceNumber'];
const MONEY_FIELDS = ['taxablePaise', 'cgstPaise', 'sgstPaise', 'igstPaise', 'roundOffPaise', 'totalPaise'];
const LINE_FIELDS = ['description', 'hsnCode', 'quantity', 'unitPricePaise', 'taxRate', 'taxablePaise'];
const NUMERIC_LINE_FIELDS = ['quantity', 'unitPricePaise', 'taxRate', 'taxablePaise'];

// The form holds what the reviewer typed, as text. Money is typed in rupees and stored in paise.
const toText = (name, value) => {
  if (value === null || value === undefined) return '';
  return name.endsWith('Paise') ? (value / 100).toFixed(2) : String(value);
};

/** Turns typed text back into a value; returns undefined if it is not a number. */
function toValue(name, typed) {
  const trimmed = typed.trim();
  if (trimmed === '') return null;
  if (!name.endsWith('Paise') && !['quantity', 'taxRate'].includes(name)) return trimmed;
  const number = Number(trimmed.replaceAll(',', ''));
  if (!Number.isFinite(number)) return undefined;
  return name.endsWith('Paise') ? Math.round(number * 100) : number;
}

const toForm = (detail) => ({
  invoice: Object.fromEntries(
    [...TEXT_FIELDS, 'invoiceDate', 'placeOfSupply', ...MONEY_FIELDS].map((name) => [name, toText(name, detail.invoice[name])]),
  ),
  lines: detail.lines.map((line) => ({
    id: line.id,
    ...Object.fromEntries(LINE_FIELDS.map((name) => [name, toText(name, line[name])])),
  })),
});

export default function Review({ documentId, onClient }) {
  const [detail, setDetail] = useState(null);
  const [history, setHistory] = useState([]);
  const [queue, setQueue] = useState([]);
  const [states, setStates] = useState({});
  const [form, setForm] = useState(null);
  const [saved, setSaved] = useState(null);
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function load() {
    const loaded = await getDocument(documentId);
    setDetail(loaded);
    onClient(loaded.clientId);
    const fresh = loaded.invoice ? toForm(loaded) : null;
    setForm(fresh);
    setSaved(fresh);
    setAccepted(false);
    const [changes, documents] = await Promise.all([getHistory(documentId), getDocuments(loaded.clientId)]);
    setHistory(changes);
    // Oldest first, so the queue is worked in the order documents arrived.
    setQueue(documents.filter((doc) => doc.status === 'needs_review').map((doc) => doc.id).reverse());
  }

  useEffect(() => {
    load().catch((e) => setError(e.message));
    getStates().then(setStates).catch(() => {});
  }, []);

  // The browser asks before closing or reloading the tab while corrections are unsaved.
  const hasUnsavedChanges = JSON.stringify(form) !== JSON.stringify(saved);
  useEffect(() => {
    if (!hasUnsavedChanges) return undefined;
    const warn = (event) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasUnsavedChanges]);

  // A document waiting in the queue is checked again every few seconds until it has been read.
  const isWaiting = detail?.status === 'uploaded';
  useEffect(() => {
    if (!isWaiting) return undefined;
    const timer = setInterval(() => load().catch(() => {}), 4000);
    return () => clearInterval(timer);
  }, [isWaiting]);

  if (!detail) return error ? <p className="error" role="alert">{error}</p> : <p className="empty">Loading…</p>;

  const editable = ['extracted', 'needs_review'].includes(detail.status);
  const dirty = hasUnsavedChanges;
  const next = queue.find((id) => id !== documentId) ?? null;
  const checksFor = (field) => detail.checks.filter((check) => check.field === field);
  const lineChecks = checksFor('lines');
  // Checks about the document as a whole, such as a scan that was hard to read.
  const generalChecks = detail.checks.filter((check) => check.field !== 'lines' && !(check.field in FIELD_LABELS));
  const position = queue.indexOf(documentId);

  // Leaving the screen would silently drop typed corrections, so ask first.
  function confirmLeave(event) {
    if (dirty && !window.confirm('You have changes that are not saved. Leave without saving?')) event.preventDefault();
  }

  // Runs an action, then reloads so the screen shows exactly what was stored.
  async function run(action, { thenNext = false } = {}) {
    setBusy(true);
    setError('');
    try {
      await action();
      if (thenNext && next) goTo(`review/${next}`);
      else await load();
    } catch (e) {
      setError(e.message);
    }
    setBusy(false);
  }

  function save() {
    const invoice = {};
    for (const [name, typed] of Object.entries(form.invoice)) {
      if (typed === saved.invoice[name]) continue;
      const value = toValue(name, typed);
      if (value === undefined) return setError(`${FIELD_LABELS[name]}: "${typed}" is not a number.`);
      invoice[name] = value;
    }
    const lines = [];
    for (const [index, line] of form.lines.entries()) {
      const values = { ...(line.id ? { id: line.id } : {}) };
      for (const name of LINE_FIELDS) {
        values[name] = toValue(name, line[name]);
        if (values[name] === undefined) {
          return setError(`Line ${index + 1}, ${LINE_FIELD_LABELS[name]}: "${line[name]}" is not a number.`);
        }
      }
      lines.push(values);
    }
    const linesChanged = JSON.stringify(form.lines) !== JSON.stringify(saved.lines);
    run(() => saveInvoice(documentId, { invoice, ...(linesChanged ? { lines } : {}) }));
  }

  const setField = (name, value) => setForm({ ...form, invoice: { ...form.invoice, [name]: value } });
  const setLine = (index, name, value) =>
    setForm({ ...form, lines: form.lines.map((line, i) => (i === index ? { ...line, [name]: value } : line)) });
  const addLine = () =>
    setForm({ ...form, lines: [...form.lines, Object.fromEntries(LINE_FIELDS.map((name) => [name, '']))] });
  const removeLine = (index) => setForm({ ...form, lines: form.lines.filter((_, i) => i !== index) });

  const field = (name, input) => (
    <div className={`field ${checksFor(name).length > 0 ? 'invalid' : ''}`} key={name}>
      <label htmlFor={name}>{FIELD_LABELS[name]}</label>
      {input}
      {checksFor(name).map((check) => (
        <p className="field-error" key={check.message}>{check.message}</p>
      ))}
    </div>
  );
  const textInput = (name, extra = {}) =>
    field(name, <input id={name} value={form.invoice[name]} disabled={!editable} onChange={(e) => setField(name, e.target.value)} {...extra} />);

  return (
    <div className="review">
      <div className="review-head">
        <a href="#/inbox" onClick={confirmLeave}>← Inbox</a>
        <h2>{detail.invoice?.invoiceNumber || detail.name}</h2>
        <span className={`status ${detail.status}`}>{STATUS_LABELS[detail.status]}</span>
        <span className="sub">{detail.name}</span>
        <span className="next">
          {position >= 0 && <span className="sub">{position + 1} of {queue.length} to review</span>}
          {next && <a href={`#/review/${next}`} onClick={confirmLeave}>Next to review →</a>}
        </span>
      </div>

      {error && <p className="error" role="alert">{error}</p>}

      <div className="review-body">
        <section className="panel document">
          {detail.mimeType === 'application/pdf' ? (
            // The fragment asks the browser's PDF viewer to fit the page width and hide its thumbnail strip.
            <iframe title={`Document ${detail.name}`} src={`${fileUrl(documentId)}#view=FitH&navpanes=0`} />
          ) : (
            <img alt={`Document ${detail.name}`} src={fileUrl(documentId)} />
          )}
        </section>

        <section className="panel">
          {!form ? (
            <div className="empty">
              {detail.status === 'uploaded' ? (
                <p>This document is waiting to be read. Its fields will appear here in a moment.</p>
              ) : (
                <>
                  <p>{detail.error || 'No fields have been extracted from this document.'}</p>
                  <button className="primary" disabled={busy} onClick={() => run(() => extractDocument(documentId))}>
                    Read this document again
                  </button>
                </>
              )}
            </div>
          ) : (
            <>
              <div className={detail.checks.length > 0 ? 'checks failed' : 'checks passed'}>
                {detail.checks.length === 0 ? (
                  <p>All GST checks passed.</p>
                ) : (
                  <p>
                    {detail.checks.length === 1 ? '1 check failed.' : `${detail.checks.length} checks failed.`}{' '}
                    Compare the marked fields with the document and correct them, or approve if the document is right.
                  </p>
                )}
                {generalChecks.length > 0 && (
                  <ul>{generalChecks.map((check) => <li key={check.message}>{check.message}</li>)}</ul>
                )}
                {detail.textSource === 'ocr' && (
                  <p className="source">Read from a scan by OCR (confidence {detail.ocrConfidence}%).</p>
                )}
              </div>

              <div className="fields">
                {TEXT_FIELDS.map((name) => textInput(name))}
                {textInput('invoiceDate', { type: 'date' })}
                {field(
                  'placeOfSupply',
                  <select id="placeOfSupply" value={form.invoice.placeOfSupply} disabled={!editable} onChange={(e) => setField('placeOfSupply', e.target.value)}>
                    <option value="">Not on the document</option>
                    {!(form.invoice.placeOfSupply in states) && form.invoice.placeOfSupply !== '' && (
                      <option value={form.invoice.placeOfSupply}>{form.invoice.placeOfSupply} (not a state code)</option>
                    )}
                    {Object.entries(states).sort().map(([code, name]) => (
                      <option key={code} value={code}>{code} {name}</option>
                    ))}
                  </select>,
                )}
                {MONEY_FIELDS.map((name) => textInput(name, { inputMode: 'decimal', className: 'money' }))}
              </div>

              <h3>Line items</h3>
              <div className="table-scroll">
                <table className={`grid lines ${lineChecks.length > 0 ? 'invalid' : ''}`}>
                  <thead>
                    <tr>
                      <th>Description</th><th>HSN</th><th>Qty</th><th>Rate (₹)</th><th>GST %</th><th>Amount (₹)</th>
                      {editable && <th><span className="visually-hidden">Remove</span></th>}
                    </tr>
                  </thead>
                  <tbody>
                    {form.lines.map((line, index) => (
                      <tr key={line.id ?? `new-${index}`}>
                        {LINE_FIELDS.map((name) => (
                          <td key={name} className={name}>
                            <input
                              aria-label={`Line ${index + 1} ${LINE_FIELD_LABELS[name]}`}
                              className={NUMERIC_LINE_FIELDS.includes(name) ? 'money' : ''}
                              inputMode={NUMERIC_LINE_FIELDS.includes(name) ? 'decimal' : undefined}
                              value={line[name]}
                              disabled={!editable}
                              onChange={(e) => setLine(index, name, e.target.value)}
                            />
                          </td>
                        ))}
                        {editable && (
                          <td className="remove"><button className="link" aria-label={`Remove line ${index + 1}`} onClick={() => removeLine(index)}>Remove</button></td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {lineChecks.map((check) => (
                <p className="field-error" key={check.message}>{check.message}</p>
              ))}
              {form.lines.length === 0 && <p className="hint">No line items were found on this document.</p>}
              {editable && <button className="link" onClick={addLine}>Add a line</button>}

              <Actions
                detail={detail}
                dirty={dirty}
                busy={busy}
                accepted={accepted}
                setAccepted={setAccepted}
                onSave={save}
                onDiscard={() => setForm(saved)}
                onApprove={() => run(() => approveDocument(documentId, accepted), { thenNext: true })}
                onReject={() => run(() => rejectDocument(documentId), { thenNext: true })}
                onReopen={() => run(() => reopenDocument(documentId))}
              />
            </>
          )}

          <History history={history} />
        </section>
      </div>
    </div>
  );
}

function Actions({ detail, dirty, busy, accepted, setAccepted, onSave, onDiscard, onApprove, onReject, onReopen }) {
  if (detail.status === 'exported') {
    return <p className="hint actions">This invoice has been exported and can no longer be changed.</p>;
  }
  if (['approved', 'rejected'].includes(detail.status)) {
    return (
      <div className="actions">
        <button disabled={busy} onClick={onReopen}>Reopen for changes</button>
      </div>
    );
  }
  const hasFailedChecks = detail.checks.length > 0;
  const mustCorrect = detail.checks.some((check) => check.blocking);
  return (
    <div className="actions">
      {dirty ? (
        <>
          <button className="primary" disabled={busy} onClick={onSave}>Save and check again</button>
          <button disabled={busy} onClick={onDiscard}>Discard changes</button>
        </>
      ) : (
        <>
          {mustCorrect && (
            <p className="hint accept">
              A missing field or a total that does not add up must be corrected before the invoice can be approved.
            </p>
          )}
          {hasFailedChecks && !mustCorrect && (
            <label className="accept">
              <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
              I compared the failed checks with the document and the invoice is correct as shown.
            </label>
          )}
          <button className="primary" disabled={busy || mustCorrect || (hasFailedChecks && !accepted)} onClick={onApprove}>Approve</button>
          <button className="danger" disabled={busy} onClick={onReject}>Reject</button>
        </>
      )}
    </div>
  );
}

// "lines.2.quantity" becomes "Line 2 quantity"; header fields use their form labels.
function describeField(field) {
  const line = field.match(/^lines\.(\d+)\.(\w+)$/);
  if (line) return `Line ${line[1]} ${LINE_FIELD_LABELS[line[2]] ?? line[2]}`;
  return FIELD_LABELS[field] ?? field;
}

const describeValue = (field, value) => {
  if (value === null) return 'empty';
  return field === 'status' ? STATUS_LABELS[value] ?? value : value;
};

function History({ history }) {
  return (
    <details className="history">
      <summary>Change history ({history.length})</summary>
      {history.length === 0 ? (
        <p className="hint">No changes have been made to this invoice.</p>
      ) : (
        <ul>
          {history.map((change) => (
            <li key={change.id}>
              <strong>{describeField(change.field)}</strong>: {describeValue(change.field, change.oldValue)} →{' '}
              {describeValue(change.field, change.newValue)}
              <span className="sub">
                {change.userName ?? 'Unknown user'} · {formatDate(change.changedAt)} {change.changedAt.slice(11, 16)} UTC
              </span>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
