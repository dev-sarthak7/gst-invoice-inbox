import { Router } from 'express';
import { db } from '../db.js';

export const dashboardRouter = Router();

// How many documents each client has in each status, for the processing dashboard.
dashboardRouter.get('/dashboard', (req, res) => {
  const clients = db.prepare('SELECT id, name, gstin FROM clients ORDER BY name').all();
  const counts = db
    .prepare('SELECT client_id AS clientId, status, count(*) AS count FROM documents GROUP BY client_id, status')
    .all();
  res.json(
    clients.map((client) => ({
      ...client,
      counts: Object.fromEntries(
        counts.filter((row) => row.clientId === client.id).map((row) => [row.status, row.count]),
      ),
    })),
  );
});
