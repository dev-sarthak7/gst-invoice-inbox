async function request(path, options) {
  const response = await fetch(`/api${path}`, options);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error || 'The request failed.');
  return body;
}

export const getClients = () => request('/clients');
export const getDocuments = (clientId) => request(`/clients/${clientId}/documents`);
export const getDocument = (id) => request(`/documents/${id}`);
export const extractDocument = (id) => request(`/documents/${id}/extract`, { method: 'POST' });

export function uploadDocument(clientId, file) {
  const form = new FormData();
  form.append('file', file);
  return request(`/clients/${clientId}/documents`, { method: 'POST', body: form });
}
