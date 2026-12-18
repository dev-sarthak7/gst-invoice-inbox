import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { addClient, addInvoice, startApi } from './helpers.js';

const { createUser } = await import('../src/auth/users.js');
const { createExport } = await import('../src/export/data.js');
const { changeStatus } = await import('../src/review/status.js');

const orange = addClient('Orange City Traders', '27AOGCL6887Z1Z2');
const deccan = addClient('Deccan Office Mart', '29LAWCM8367U1ZE');

const PASSWORD = 'correct-horse-battery';
createUser({ name: 'Asha Admin', email: 'admin@test.example', password: PASSWORD, role: 'admin' });
createUser({ name: 'Rohan Staff', email: 'rohan@test.example', password: PASSWORD, role: 'staff', clientIds: [orange] });
createUser({ name: 'Nobody Yet', email: 'new@test.example', password: PASSWORD, role: 'staff' });

const orangeInvoice = addInvoice(orange);
const deccanInvoice = addInvoice(deccan, { buyerGstin: '29LAWCM8367U1ZE', placeOfSupply: '29' });
const deccanApproved = addInvoice(deccan, { buyerGstin: '29LAWCM8367U1ZE', placeOfSupply: '29', invoiceNumber: 'D/2' });
changeStatus(deccanApproved, 'approve', null);
const deccanExport = createExport(deccan, null);

const { anonymous, signIn } = await startApi();
const rohan = await signIn('rohan@test.example', PASSWORD);
const admin = await signIn('admin@test.example', PASSWORD);

const samplePdf = () => readFileSync(new URL('../samples/documents/INV-001.pdf', import.meta.url));
const fileForm = (buffer, name) => {
  const form = new FormData();
  form.append('file', new Blob([buffer]), name);
  return form;
};

test('nothing but the health check and sign-in works without a session', async () => {
  assert.equal((await anonymous('/health')).status, 200);
  for (const path of ['/me', '/clients', '/dashboard', '/states', `/documents/${orangeInvoice}`, `/documents/${orangeInvoice}/file`]) {
    assert.equal((await anonymous(path)).status, 401, path);
  }
  assert.equal((await anonymous(`/clients/${orange}/documents`, { method: 'POST', body: fileForm(samplePdf(), 'a.pdf') })).status, 401);
});

test('a wrong password is refused with the same message as an unknown email address', async () => {
  const wrongPassword = await anonymous('/login', { method: 'POST', body: { email: 'rohan@test.example', password: 'wrong-password' } });
  const unknownEmail = await anonymous('/login', { method: 'POST', body: { email: 'nobody@test.example', password: PASSWORD } });
  assert.equal(wrongPassword.status, 401);
  assert.deepEqual(wrongPassword.body, unknownEmail.body);
});

test('sign-in is locked after five wrong passwords, even for the right one', async () => {
  const attempt = (password) => anonymous('/login', { method: 'POST', body: { email: 'new@test.example', password } });
  for (let i = 0; i < 5; i++) assert.equal((await attempt('wrong-password')).status, 401);
  assert.equal((await attempt(PASSWORD)).status, 429);
});

test('staff see only the clients assigned to them', async () => {
  assert.deepEqual((await rohan('/clients')).body.map((client) => client.name), ['Orange City Traders']);
  assert.deepEqual((await rohan('/dashboard')).body.clients.map((client) => client.name), ['Orange City Traders']);
  assert.equal((await admin('/clients')).body.length, 2);
});

test("staff of one client cannot read or change anything of another client", async () => {
  const blocked = [
    ['GET', `/clients/${deccan}/documents`],
    ['POST', `/clients/${deccan}/documents`, fileForm(samplePdf(), 'a.pdf')],
    ['GET', `/documents/${deccanInvoice}`],
    ['GET', `/documents/${deccanInvoice}/file`],
    ['GET', `/documents/${deccanInvoice}/history`],
    ['PATCH', `/documents/${deccanInvoice}/invoice`, { invoice: { supplierName: 'Changed' } }],
    ['POST', `/documents/${deccanInvoice}/approve`, {}],
    ['POST', `/documents/${deccanInvoice}/reject`, {}],
    ['POST', `/documents/${deccanInvoice}/extract`, {}],
    ['POST', `/clients/${deccan}/documents/retry-failed`, {}],
    ['GET', `/clients/${deccan}/exports`],
    ['POST', `/clients/${deccan}/exports`, {}],
    ['GET', `/exports/${deccanExport}/invoices.csv`],
    ['GET', `/exports/${deccanExport}/tally.xml`],
    ['GET', `/clients/${deccan}/register`],
    ['GET', `/clients/${deccan}/register?format=csv&month=2026-06`],
  ];
  for (const [method, path, body] of blocked) {
    const response = await rohan(path, { method, body });
    assert.equal(response.status, 404, `${method} ${path}`);
    // The answer is the same as for an id that does not exist.
    assert.match(response.body.error, /not found/);
  }
  assert.equal((await admin(`/documents/${deccanInvoice}`)).body.invoice.supplierName, 'Malwa Paper House');
  assert.equal((await rohan(`/documents/${orangeInvoice}`)).status, 200);
});

test('only an administrator can add clients and users', async () => {
  const client = { name: 'Lakeview Hardware', gstin: '23QSBCF7849N1ZP' };
  assert.equal((await rohan('/clients', { method: 'POST', body: client })).status, 403);
  assert.equal((await rohan('/users')).status, 403);

  assert.equal((await admin('/clients', { method: 'POST', body: { ...client, gstin: '23QSBCF7849N1ZA' } })).status, 400);
  const added = await admin('/clients', { method: 'POST', body: client });
  assert.equal(added.status, 201);
  assert.equal((await admin('/clients', { method: 'POST', body: client })).status, 409);

  const user = { name: 'Meera', email: 'Meera@Test.example', role: 'staff', clientIds: [added.body.id] };
  assert.match((await admin('/users', { method: 'POST', body: { ...user, password: 'short' } })).body.error, /at least 10 characters/);
  const meera = await admin('/users', { method: 'POST', body: { ...user, password: PASSWORD } });
  assert.equal(meera.status, 201);
  assert.equal(meera.body.passwordHash ?? meera.body.password_hash, undefined, 'the hash never leaves the server');

  const asMeera = await signIn('meera@test.example', PASSWORD);
  assert.deepEqual((await asMeera('/clients')).body.map((c) => c.name), ['Lakeview Hardware']);
});

test('assigning a client gives access at once, and the last administrator cannot be demoted', async () => {
  const users = (await admin('/users')).body;
  const rohanUser = users.find((user) => user.email === 'rohan@test.example');
  const adminUser = users.find((user) => user.role === 'admin');

  await admin(`/users/${rohanUser.id}`, { method: 'PUT', body: { role: 'staff', clientIds: [orange, deccan] } });
  assert.equal((await rohan(`/documents/${deccanInvoice}`)).status, 200);
  await admin(`/users/${rohanUser.id}`, { method: 'PUT', body: { role: 'staff', clientIds: [orange] } });
  assert.equal((await rohan(`/documents/${deccanInvoice}`)).status, 404);

  const demote = await admin(`/users/${adminUser.id}`, { method: 'PUT', body: { role: 'staff', clientIds: [] } });
  assert.equal(demote.status, 409);
});

test('a field edit is logged with the name of the user who made it', async () => {
  const edit = await rohan(`/documents/${orangeInvoice}/invoice`, { method: 'PATCH', body: { invoice: { supplierName: 'Malwa Paper Mart' } } });
  assert.equal(edit.status, 200);
  const [latest] = (await rohan(`/documents/${orangeInvoice}/history`)).body;
  assert.deepEqual(
    [latest.field, latest.oldValue, latest.newValue, latest.userName],
    ['supplierName', 'Malwa Paper House', 'Malwa Paper Mart', 'Rohan Staff'],
  );
});

test('uploads are checked by content and size, and the same file is taken only once', async () => {
  const upload = (buffer, name) => rohan(`/clients/${orange}/documents`, { method: 'POST', body: fileForm(buffer, name) });

  assert.equal((await upload(Buffer.from('<script>alert(1)</script>'), 'invoice.pdf')).status, 415);
  assert.equal((await upload(Buffer.from('%PDF-1.7 this is not a real PDF'), 'broken.pdf')).status, 422);
  assert.equal((await upload(Buffer.alloc(10 * 1024 * 1024 + 1, 1), 'huge.pdf')).status, 413);
  assert.equal((await upload(Buffer.alloc(0), 'empty.pdf')).status, 400);

  const first = await upload(samplePdf(), '../../etc/passwd.pdf');
  assert.equal(first.status, 201);
  assert.equal(first.body.status, 'uploaded');
  const again = await upload(samplePdf(), 'copy.pdf');
  assert.equal(again.status, 409);

  const file = await rohan(`/documents/${first.body.id}/file`);
  assert.equal(file.headers.get('content-type'), 'application/pdf');
  assert.equal(file.headers.get('x-content-type-options'), 'nosniff');
});

test('signing out ends the session', async () => {
  const session = await signIn('admin@test.example', PASSWORD);
  assert.equal((await session('/me')).body.email, 'admin@test.example');
  assert.equal((await session('/logout', { method: 'POST' })).status, 204);
  assert.equal((await session('/me')).status, 401);
});
