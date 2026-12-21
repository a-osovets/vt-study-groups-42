export async function request(path, { token, method = 'GET', body, raw = false, signal } = {}) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch('/api' + path, { method, headers, body: JSON.stringify(body), signal });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    const error = new Error(data.message || 'Ошибка HTTP ' + response.status);
    error.status = response.status;
    throw error;
  }
  if (response.status === 204) return null;
  return raw ? response.blob() : response.json();
}

export async function listAll(api, resource, groupId, options) {
  const items = [];
  for (;;) {
    const page = await api(`/${resource}?groupId=${groupId}&limit=100&offset=${items.length}`, options);
    items.push(...page.items);
    if (!page.items.length || items.length >= page.total) return items;
  }
}
