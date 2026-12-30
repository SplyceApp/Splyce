/** An error the visitor is allowed to read. Anything else is logged and answered with a plain 500. */
export class HttpError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/** Throws an HttpError unless the condition holds. */
export function check(condition, message, status) {
  if (!condition) throw new HttpError(message, status);
}

const API_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization,content-type,x-admin-key',
  'access-control-allow-methods': 'GET,POST,OPTIONS',
};

export const json = (data, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: API_HEADERS });

export const now = () => Math.floor(Date.now() / 1000);
