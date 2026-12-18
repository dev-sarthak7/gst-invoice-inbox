import { useEffect, useState } from 'react';
import { getDashboard } from '../api.js';
import { STATUSES, STATUS_LABELS } from '../format.js';

export default function Dashboard({ onOpen }) {
  const [dashboard, setDashboard] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    getDashboard().then(setDashboard).catch((e) => setError(e.message));
  }, []);

  if (error) return <p className="error" role="alert">{error}</p>;
  if (!dashboard) return <p className="empty">Loading…</p>;
  const { clients, extractionProblem, quotaUsedUp } = dashboard;

  const total = (status) => clients.reduce((sum, client) => sum + (client.counts[status] ?? 0), 0);
  const rowTotal = (client) => STATUSES.reduce((sum, status) => sum + (client.counts[status] ?? 0), 0);

  return (
    <section className="panel">
      {extractionProblem && <p className="error" role="alert">{extractionProblem}</p>}
      {quotaUsedUp && (
        <p className="error" role="alert">
          The AI key has used up its request limit. Waiting documents are read automatically when the limit
          resets; a key with a higher limit in server/.env avoids the wait.
        </p>
      )}
      <h2>Processing status</h2>
      <p className="hint">Documents per client in each stage. Select a number to open those documents.</p>
      <div className="table-scroll">
        <table className="grid">
          <thead>
            <tr>
              <th>Client</th>
              {STATUSES.map((status) => <th key={status} className="number">{STATUS_LABELS[status]}</th>)}
              <th className="number">All</th>
            </tr>
          </thead>
          <tbody>
            {clients.map((client) => (
              <tr key={client.id}>
                <td>
                  <button className="link" onClick={() => onOpen(client.id)}>{client.name}</button>
                  <div className="sub">{client.gstin}</div>
                </td>
                {STATUSES.map((status) => (
                  <td key={status} className="number">
                    {client.counts[status] ? (
                      <button className={`link count ${status}`} onClick={() => onOpen(client.id, status)}>
                        {client.counts[status]}
                      </button>
                    ) : (
                      <span className="zero">0</span>
                    )}
                  </td>
                ))}
                <td className="number">{rowTotal(client)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th>All clients</th>
              {STATUSES.map((status) => <td key={status} className="number">{total(status)}</td>)}
              <td className="number">{clients.reduce((sum, client) => sum + rowTotal(client), 0)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
    </section>
  );
}
