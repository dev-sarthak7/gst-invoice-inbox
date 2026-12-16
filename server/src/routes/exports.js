import { Router } from 'express';
import { db } from '../db.js';
import { invoicesCsv, registerCsv, sumInvoices } from '../export/csv.js';
import {
  createExport,
  getExportInvoices,
  getMonthInvoices,
  getRegisterMonths,
  listExports,
} from '../export/data.js';
import { tallyXml } from '../export/tally.js';

export const exportsRouter = Router();

exportsRouter.param('clientId', (req, res, next, id) => {
  req.client = db.prepare('SELECT id, name, gstin FROM clients WHERE id = ?').get(id);
  if (!req.client) return res.status(404).json({ error: 'Client not found.' });
  next();
});

exportsRouter.param('exportId', (req, res, next, id) => {
  req.export = db
    .prepare(
      `SELECT e.id, e.created_at AS createdAt, c.name AS clientName
       FROM exports e JOIN clients c ON c.id = e.client_id WHERE e.id = ?`,
    )
    .get(id);
  if (!req.export) return res.status(404).json({ error: 'Export not found.' });
  next();
});

function sendFile(res, contentType, filename, body) {
  res.set({
    'Content-Type': `${contentType}; charset=utf-8`,
    'Content-Disposition': `attachment; filename="${filename}"`,
  });
  res.send(body);
}

// "Orange City Traders" becomes "orange-city-traders", safe in a file name on every system.
const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

exportsRouter.get('/clients/:clientId/exports', (req, res) => {
  const { waiting } = db
    .prepare("SELECT count(*) AS waiting FROM documents WHERE client_id = ? AND status = 'approved'")
    .get(req.client.id);
  res.json({ waiting, exports: listExports(req.client.id) });
});

exportsRouter.post('/clients/:clientId/exports', (req, res) => {
  const exportId = createExport(req.client.id, req.user?.id ?? null);
  if (!exportId) return res.status(409).json({ error: 'No approved invoices are waiting to be exported.' });
  res.status(201).json({ id: exportId });
});

exportsRouter.get('/exports/:exportId/invoices.csv', (req, res) => {
  const name = `${slug(req.export.clientName)}-export-${req.export.id}.csv`;
  sendFile(res, 'text/csv', name, invoicesCsv(getExportInvoices(req.export.id)));
});

exportsRouter.get('/exports/:exportId/tally.xml', (req, res) => {
  const name = `${slug(req.export.clientName)}-export-${req.export.id}-tally.xml`;
  sendFile(res, 'application/xml', name, tallyXml(req.export.clientName, getExportInvoices(req.export.id)));
});

exportsRouter.get('/clients/:clientId/register', (req, res) => {
  const months = getRegisterMonths(req.client.id);
  const month = req.query.month ?? months[0] ?? null;
  if (month !== null && !/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    return res.status(400).json({ error: 'Give the month as YYYY-MM, for example 2026-06.' });
  }
  const invoices = month ? getMonthInvoices(req.client.id, month) : [];
  if (req.query.format === 'csv') {
    if (!month) return res.status(409).json({ error: 'There are no approved invoices yet.' });
    const name = `${slug(req.client.name)}-purchase-register-${month}.csv`;
    return sendFile(res, 'text/csv', name, registerCsv(req.client, month, invoices));
  }
  res.json({ months, month, invoices, totals: sumInvoices(invoices) });
});
