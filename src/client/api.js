import { S, storage } from './store.js';

/** Calls the Splyce API. Errors carry the sentence the server wrote for the visitor. */
export async function call(path, body, { net = S.net } = {}) {
  const headers = {};
  if (body) headers['content-type'] = 'application/json';
  if (S.token) headers.authorization = `Bearer ${S.token}`;

  const response = await fetch(`/api/${path}`, {
    method: body ? 'POST' : 'GET',
    headers,
    body: body && JSON.stringify({ net, ...body }),
  });
  const data = await response.json().catch(() => ({ error: 'The server did not answer. Try again.' }));
  if (response.ok) return data;

  if (data.setup) S.setup = data.error;
  const error = new Error(data.error || 'Something failed. Try again.');
  error.status = response.status;
  throw error;
}

export function useToken(token) {
  S.token = token;
  storage.set('token', token);
}

/** Accounts are created on the first action, never on a simple visit. */
export async function ensureAccount() {
  if (S.token && S.server && !S.server.me) useToken(null); // the session expired
  if (!S.token) useToken((await call('account', {})).token);
}
