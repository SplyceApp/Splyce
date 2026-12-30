# API

The app uses this API and nothing else, so a script can do everything a visitor can. All answers are JSON. Errors have a
status code and an `error` sentence.

- `net` is `practice` (default) or `testnet`: in the query for GET, in the body for POST.
- `amt` is a number of coins. Amounts in answers are integers with six decimals: `50000` is 0.05.
- Chains: `btc`, `eth`, `sol`, `base`, `arb`, `rh`, `bnb`, `avax`, `sui`.
- Calls marked "token" need `Authorization: Bearer <token>`.

## Reading

| Call                                        | Answer                                                                 |
| ------------------------------------------- | ---------------------------------------------------------------------- |
| `GET /api/chains`                           | Networks, coins, and testnets when there is one                        |
| `GET /api/state`                            | Prices, open offers, totals and, with a token, your balances and swaps |
| `GET /api/quote?give=btc&want=sol&amt=0.05` | Every ring that closes the swap, best first. `key` identifies a ring   |
| `GET /api/ring/<id>`                        | One swap: state, payments, hash, and the secret once it is public      |
| `GET /api/wallet/balances?address=0x…`      | Test coins of an address on each open testnet                          |
| `GET /receipt/<id>.svg`                     | The receipt of a settled swap, as a picture                            |

Optional on a quote: `min`, the least coins received per coin given, and `prefer`, the id of an offer to put first.

## Acting

| Call                     | Token | Body                                        | Effect                                                       |
| ------------------------ | ----- | ------------------------------------------- | ------------------------------------------------------------ |
| `POST /api/account`      |       |                                             | New account with practice balances. Returns the token once   |
| `POST /api/offer`        | yes   | `give, want, amt, min?, addr?`              | Posts an offer. It stays live while you keep calling `state` |
| `POST /api/offer/cancel` | yes   | `id`                                        | Closes it                                                    |
| `POST /api/ring`         | yes   | `give, want, amt, key, hash, offer?, addr?` | Starts a swap. `hash` is the SHA-256 of your secret          |
| `POST /api/ring/lock`    | yes   | `ring, tx?`                                 | Locks your payment, or reports the transaction that did      |
| `POST /api/ring/collect` | yes   | `ring, secret`                              | Practice only: publishes the secret                          |
| `POST /api/ring/cancel`  | yes   | `ring`                                      | Before the first lock only                                   |
| `POST /api/ring/sync`    | yes   | `ring`                                      | Testnet only: reads the locks from their chains              |

On testnet `addr` is the wallet that will lock and receive. `ring/lock` answers `{"pending": true}` until the transaction
is confirmed.

## Signing in with a wallet

| Call                         | Body               | Answer                                                                            |
| ---------------------------- | ------------------ | --------------------------------------------------------------------------------- |
| `POST /api/wallet/challenge` | `kind, address`    | `nonce` and the `message` to sign. `kind` is `evm` or `solana`                    |
| `POST /api/wallet/verify`    | `nonce, signature` | `token` when the wallet opens another account, `null` when it was linked to yours |
| `POST /api/session/end`      |                    | Ends the session of the token                                                     |

The message follows EIP-4361, lasts five minutes and works once. The signature is hex: `personal_sign` for Ethereum,
Ed25519 for Solana. Contract wallets (EIP-1271) are not supported yet.

## A whole swap from a script

```js
import { createHash, randomBytes } from 'node:crypto';

const site = 'http://localhost:8787';
const call = async (path, body, token) => {
  const response = await fetch(`${site}/api/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: token ? { authorization: `Bearer ${token}` } : {},
    body: body && JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
};
const until = async (id, state) => {
  for (;;) {
    const ring = await call(`ring/${id}`);
    if (ring.state === state) return ring;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
};

const { token } = await call('account', {});
const order = { give: 'btc', want: 'sol', amt: 0.05 };
const { rings } = await call(`quote?${new URLSearchParams(order)}`);

const secret = randomBytes(32);
const hash = createHash('sha256').update(secret).digest('hex');
const ring = await call('ring', { ...order, key: rings[0].key, hash }, token);
await call('ring/lock', { ring: ring.id }, token);
await until(ring.id, 'ready');
await call('ring/collect', { ring: ring.id, secret: secret.toString('hex') }, token);
console.log(await until(ring.id, 'done'));
```
