import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { convertV4MiniflareOptions, Miniflare, Response } from 'miniflare';
import { CHAINS } from '../src/shared/chains.js';
import { bundle } from './bundle.js';

/** Runs the Worker on this machine, with a local database and, when asked, local chains. */

const require = createRequire(import.meta.url);
const CHAIN_PORT = 8601;
const HOST = '127.0.0.1';

export async function rpc(url, method, params = []) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  });
  const { result, error } = await response.json();
  if (error) throw new Error(error.message);
  return result;
}

/** Starts one Anvil node with the chain id of a testnet. Its accounts are unlocked and funded. */
export async function startChain({ id, port }) {
  const node = spawn(
    process.execPath,
    [
      require.resolve('@foundry-rs/anvil/bin.mjs'),
      ...['--port', port, '--chain-id', id, '--host', HOST, '--block-time', 1, '--silent'].map(String),
    ],
    { stdio: 'ignore' },
  );
  const url = `http://${HOST}:${port}`;
  for (let tries = 0; tries < 60; tries++) {
    try {
      await rpc(url, 'eth_chainId');
      return { url, stop: () => node.kill() };
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  node.kill();
  throw new Error(`The local chain ${id} did not start.`);
}

/** Answers in place of the outside world, so that tests are repeatable and work offline. */
async function offline(request) {
  const url = new URL(request.url);
  if (url.hostname === HOST) {
    const answer = await fetch(request.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: await request.text(),
    });
    return new Response(await answer.text());
  }
  if (url.hostname === 'cdn.jsdelivr.net') {
    const file = url.pathname.replace(/^\/npm\//, '').replace(/(.)@\d[^/]*/, '$1');
    return new Response(await readFile(new URL(`../node_modules/${file}`, import.meta.url)));
  }
  if (url.hostname === 'data-api.binance.vision') {
    const prices = { BTC: 48724, ETH: 1560, SOL: 59.9, BNB: 463, AVAX: 5.6, SUI: 0.56 };
    return Response.json(
      Object.entries(prices).map(([coin, price]) => ({ symbol: `${coin}USDT`, price: String(price) })),
    );
  }
  return new Response('Not available offline.', { status: 503 });
}

/**
 * @param {object} [options]
 * @param {number} [options.port]      0 for any free port
 * @param {number} [options.step]      seconds between two deadlines
 * @param {string[]} [options.chains]  testnets to run locally, such as ['base', 'arb']
 * @param {boolean} [options.online]   true to reach the real price sources and the real testnets
 * @param {string} [options.persist]   folder for the database, in memory otherwise
 * @param {boolean} [options.database] false to run without a database
 */
export async function startLocal({
  port = 0,
  step,
  chains = [],
  online = false,
  persist,
  database = true,
} = {}) {
  const nodes = await Promise.all(
    chains.map((key, i) => startChain({ id: CHAINS[key].test.id, port: CHAIN_PORT + i })),
  );
  const rpcUrls = Object.fromEntries(chains.map((key, i) => [`RPC_${key.toUpperCase()}`, nodes[i].url]));
  // one worker with one database: the short form of the options says it best
  const options = convertV4MiniflareOptions({
    modules: true,
    script: await bundle({ step }),
    host: HOST,
    port,
    compatibilityDate: '2025-06-01',
    d1Databases: database ? { DB: 'splyce' } : {},
    bindings: { ADMIN_KEY: 'local', ...rpcUrls },
    ...(online ? {} : { outboundService: offline }),
  });
  const worker = new Miniflare({ ...options, resourcePersistencePath: persist });
  const url = await worker.ready;
  return {
    url: url.origin,
    rpc: Object.fromEntries(chains.map((key, i) => [key, nodes[i].url])),
    stop: async () => {
      nodes.forEach((node) => node.stop());
      await worker.dispose();
    },
  };
}
