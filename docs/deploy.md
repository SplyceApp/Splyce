# Deploy

Everything happens in the Cloudflare dashboard. The free plan is enough to start.

1. **Worker.** Workers & Pages > Create > Worker. Replace its code with the content of
   [`dist/splyce.js`](../dist/splyce.js) and deploy.
2. **Database.** Storage & Databases > D1 > create a database. In the Worker, Settings > Bindings > add a D1 binding named
   `DB`. Tables are created on the first visit.
3. **Admin key.** In the Worker, Settings > Variables and secrets > add a secret named `ADMIN_KEY`, with a long password of
   your own.
4. Open `/admin` on your site to set the links it shows, including the GitHub repository.

To update, paste the new `dist/splyce.js` over the old one. The database is not touched.

## Open testnet

Testnet appears on the site once the lock contract is on at least two chains.

1. Get test coins for the wallet you will deploy from. Each network has a faucet.
2. In `/admin`, press Deploy next to a network and confirm in your wallet. The page waits for the transaction, then the
   server reads the code at the new address and registers it only if it is byte for byte the published contract.
3. Repeat on a second network.

The wallet that deploys receives the 0.1% fees. It has no other power over the contract.

## Optional settings

| Variable                                                          | Use                                              |
| ----------------------------------------------------------------- | ------------------------------------------------ |
| `RPC_ETH`, `RPC_BASE`, `RPC_ARB`, `RPC_RH`, `RPC_BNB`, `RPC_AVAX` | Your own RPC endpoint in place of the public one |

The API creates accounts for anyone who asks. If your site attracts abuse, add a rate limiting rule on `/api/*` in the
Cloudflare dashboard.
