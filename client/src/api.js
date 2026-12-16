async function request(path, options) {
  const response = await fetch(`/api${path}`, options);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || 'The request failed.');
  return body;
}

const post = (path, body) =>
  request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body ?? {}),
  });

export const getClients = () => request('/clients');

// GST state codes and names. They never change while the app is open, so they are fetched once.
let states;
export const getStates = () => (states ??= request('/states'));
export const getDashboard = () => request('/dashboard');
export const getDocuments = (clientId) => request(`/clients/${clientId}/documents`);
export const getDocument = (id) => request(`/documents/${id}`);
export const getHistory = (id) => request(`/documents/${id}/history`);
export const extractDocument = (id) => post(`/documents/${id}/extract`);
export const fileUrl = (id) => `/api/documents/${id}/file`;

export function uploadDocument(clientId, file) {
  const form = new FormData();
  form.append('file', file);
  return request(`/clients/${clientId}/documents`, { method: 'POST', body: form });
}

export const saveInvoice = (id, edit) =>
  request(`/documents/${id}/invoice`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(edit),
  });

export const approveDocument = (id, acceptFailedChecks) => post(`/documents/${id}/approve`, { acceptFailedChecks });
export const rejectDocument = (id) => post(`/documents/${id}/reject`);
export const reopenDocument = (id) => post(`/documents/${id}/reopen`);

export const getExports = (clientId) => request(`/clients/${clientId}/exports`);
export const createExport = (clientId) => post(`/clients/${clientId}/exports`);
export const exportFileUrl = (exportId, file) => `/api/exports/${exportId}/${file}`;

export const getRegister = (clientId, month) =>
  request(`/clients/${clientId}/register${month ? `?month=${month}` : ''}`);
export const registerCsvUrl = (clientId, month) => `/api/clients/${clientId}/register?month=${month}&format=csv`;
