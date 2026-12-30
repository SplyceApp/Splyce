import { fromHex, randomHex, sha256Hex } from '../../src/shared/bytes.js';

/** A person using the API, as a script would. */
export class Client {
  constructor(url, { net = 'practice', token = null } = {}) {
    this.url = url;
    this.net = net;
    this.token = token;
  }

  static async create(url, options) {
    const client = new Client(url, options);
    const { token, name } = await client.post('account');
    return Object.assign(client, { token, name });
  }

  async request(path, init = {}) {
    const headers = { ...init.headers };
    if (this.token) headers.authorization = `Bearer ${this.token}`;
    const response = await fetch(`${this.url}/api/${path}`, { ...init, headers });
    return { status: response.status, data: await response.json() };
  }

  /** Throws when the server refuses, with the status and the message. */
  async call(path, init) {
    const { status, data } = await this.request(path, init);
    if (status >= 400) throw Object.assign(new Error(data.error), { status });
    return data;
  }

  get(path, query = {}) {
    return this.call(`${path}?${new URLSearchParams({ net: this.net, ...query })}`);
  }

  post(path, body = {}, headers = {}) {
    return this.call(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify({ net: this.net, ...body }),
    });
  }

  state() {
    return this.get('state');
  }

  /** Starts a swap on the best route, or on the one `pick` returns. */
  async start(order, pick = (rings) => rings[0]) {
    const { rings } = await this.get('quote', order);
    const secret = randomHex(32);
    const hash = await sha256Hex(fromHex(secret));
    const ring = await this.post('ring', { ...order, key: pick(rings).key, hash });
    return { ring, secret, hash };
  }

  /** Reads a swap until it reaches a state. */
  async until(id, state, seconds = 30) {
    const states = [state].flat();
    for (const end = Date.now() + seconds * 1000; Date.now() < end;) {
      const ring = await this.get(`ring/${id}`);
      if (states.includes(ring.state)) return ring;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    throw new Error(`The swap never reached "${states}".`);
  }
}
