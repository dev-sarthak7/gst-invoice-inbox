import express from 'express';
import { db } from './db.js';

const app = express();
const PORT = process.env.PORT || 4000;

app.get('/api/health', (req, res) => {
  db.prepare('SELECT 1').get();
  res.json({ status: 'ok', database: 'ok', uptimeSeconds: Math.round(process.uptime()) });
});

app.listen(PORT, () => {
  console.log(`API listening on http://localhost:${PORT}`);
});
