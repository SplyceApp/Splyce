/**
 * Runs the site on http://localhost:8787, with a database kept in .dev/.
 *
 *   npm run dev               practice mode, real prices
 *   npm run dev -- --chains   the same, with two local testnets (Base and Arbitrum) for the lock contract
 *
 * The admin key is "local".
 */
import { fileURLToPath } from 'node:url';
import { startLocal } from './local.js';

const chains = process.argv.includes('--chains') ? ['base', 'arb'] : [];
const local = await startLocal({
  port: 8787,
  chains,
  online: true,
  persist: fileURLToPath(new URL('../.dev', import.meta.url)),
});
console.log(`Splyce is running on ${local.url}`);
for (const [key, url] of Object.entries(local.rpc)) console.log(`  ${key}: ${url}`);

process.once('SIGINT', async () => {
  await local.stop();
  process.exit(0);
});
