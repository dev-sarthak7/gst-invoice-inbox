// Called when the server says the session has ended, so the app can show the sign-in screen.
let onSignedOut = () => {};
export const setSignedOutHandler = (handler) => {
  onSignedOut = handler;
};

async function request(path, options) {
  const response = await fetch(`/api${path}`, options);
  const body = await response.json().catch(() => ({}));
  if (response.status === 401 && path !== '/login') onSignedOut();
  if (!response.ok) throw new Error(body.error || 'The request failed.');
  return body;
}

const send = (method, path, body) =>
  request(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) });

export const getMe = () => request('/me');
export const signIn = (email, password) => send('POST', '/login', { email, password });
export const signOut = () => request('/logout', { method: 'POST' });

export const getClients = () => request('/clients');
export const addClient = (client) => send('POST', '/clients', client);
export const getUsers = () => request('/users');
export const addUser = (user) => send('POST', '/users', user);
export const updateUser = (id, change) => send('PUT', `/users/${id}`, change);

// GST state codes and names. They never change while the app is open, so they are fetched once.
let states;
export const getStates = () => (states ??= request('/states'));
export const getDashboard = () => request('/dashboard');
export const getDocuments = (clientId) => request(`/clients/${clientId}/documents`);
export const getDocument = (id) => request(`/documents/${id}`);
export const getHistory = (id) => request(`/documents/${id}/history`);
export const extractDocument = (id) => send('POST', `/documents/${id}/extract`);
export const retryFailed = (clientId) => send('POST', `/clients/${clientId}/documents/retry-failed`);
export const fileUrl = (id) => `/api/documents/${id}/file`;

export function uploadDocument(clientId, file) {
  const form = new FormData();
  form.append('file', file);
  return request(`/clients/${clientId}/documents`, { method: 'POST', body: form });
}

export const saveInvoice = (id, edit) => send('PATCH', `/documents/${id}/invoice`, edit);

export const approveDocument = (id, acceptFailedChecks) => send('POST', `/documents/${id}/approve`, { acceptFailedChecks });
export const rejectDocument = (id) => send('POST', `/documents/${id}/reject`);
export const reopenDocument = (id) => send('POST', `/documents/${id}/reopen`);

export const getExports = (clientId) => request(`/clients/${clientId}/exports`);
export const createExport = (clientId) => send('POST', `/clients/${clientId}/exports`);
export const exportFileUrl = (exportId, file) => `/api/exports/${exportId}/${file}`;

export const getRegister = (clientId, month) =>
  request(`/clients/${clientId}/register${month ? `?month=${month}` : ''}`);
export const registerCsvUrl = (clientId, month) => `/api/clients/${clientId}/register?month=${month}&format=csv`;
