import { Router } from 'express';
import { clientFilter } from '../auth/access.js';
import { db } from '../db.js';
import { configurationProblem } from '../extraction/fields.js';
import { queueStatus } from '../extraction/queue.js';

export const dashboardRouter = Router();

// How many documents each of the user's clients has in each status, and what the queue is doing.
dashboardRouter.get('/dashboard', (req, res) => {
  const visible = clientFilter(req.user, 'id');
  const clients = db
    .prepare(`SELECT id, name, gstin FROM clients WHERE ${visible.sql} ORDER BY name`)
    .all(...visible.values);
  const counts = db
    .prepare('SELECT client_id AS clientId, status, count(*) AS count FROM documents GROUP BY client_id, status')
    .all();
  res.json({
    clients: clients.map((client) => ({
      ...client,
      counts: Object.fromEntries(
        counts.filter((row) => row.clientId === client.id).map((row) => [row.status, row.count]),
      ),
    })),
    // A sentence saying why documents cannot be read, or null.
    extractionProblem: configurationProblem(),
    quotaUsedUp: queueStatus().quotaUsedUp,
  });
});
