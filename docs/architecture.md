# Architecture

Splyce is one Cloudflare Worker with one D1 database. The Worker serves the site, the API and a few files. The site is a
single HTML page with its styles and script inside.

```mermaid
flowchart LR
    Browser -->|HTML, icons, receipts| Worker
    Browser -->|JSON API| Worker
    Browser -->|transactions| Wallet
    Wallet --> Chains[EVM testnets]
    Worker -->|offers, swaps, accounts| D1[(D1)]
    Worker -->|reads only| Chains
    Worker -->|prices| Prices[CoinGecko, Binance, Coinbase]
```

## Worker, `src/worker`

| File                      | Role                                                                             |
| ------------------------- | -------------------------------------------------------------------------------- |
| `index.js`                | Entry point: pages, files, icons, receipts, and the hand-over to the API         |
| `api.js`, `routes/`       | Route table and handlers. Handlers read a context object and return a `Response` |
| `matching.js`             | Finds rings of two to four people. Pure functions, no I/O                        |
| `rings.js`                | The states of a swap, and every transition between them                          |
| `orders.js`               | Validation of what a client asks for                                             |
| `book.js`, `bots.js`      | Open offers, totals, and the makers of the practice network                      |
| `evm.js`                  | Reads the lock contract through JSON-RPC                                         |
| `auth.js`, `signature.js` | Tokens, sessions, and Ethereum and Solana signatures                             |
| `prices.js`               | Three price sources tried in order, then the last known prices, shown as such    |
| `receipt.js`, `icons.js`  | SVG files                                                                        |

Three choices are worth knowing before changing anything:

- **Transitions are conditional updates.** Moving a swap or a leg is always `UPDATE ... WHERE state = <expected>`. When two
  requests race, one changes a row and does the work, the other sees zero changes and stops.
- **Amounts are integers** with six decimals on every chain. Balances and offers carry a `CHECK (>= 0)`, so an overdraft
  fails inside the database, in the same transaction as the rest of the swap.
- **There is no scheduler.** What is due (a bot's lock, a refund) is applied the next time anyone reads the swap, by
  `advance()` in `rings.js`.

Tables are created on the first request, from the list in `db.js`. New tables can be added there. Existing ones must stay
compatible, because people update by pasting a new file.

## Site, `src/client`

| Folder    | Role                                                                                                |
| --------- | --------------------------------------------------------------------------------------------------- |
| `render/` | WebGL: one canvas, ray-marched objects drawn as dithered dots, and the flight between the two views |
| `home/`   | The sections of the home page                                                                       |
| `app/`    | Ticket, live offer, running swap, book, activity, balances, search                                  |
| `wallet/` | Discovery (EIP-6963 and Wallet Standard), sign-in, contract transactions                            |

State lives in one plain object in `store.js`, next to a tiny event emitter. Modules announce what happened (`server`,
`wallet`, `order`) instead of importing each other. HTML is written as strings; everything that comes from a server or a
wallet goes through `esc()`.

The card on the left of the app shows one of three things, in this order: the swap in progress, the offer being followed,
or the ticket. Reloading the page comes back to the same one.

## Build, `scripts`

`bundle.js` runs esbuild twice: once for the page, minified, and once for the Worker, left readable, with the page inside.
It also computes the content security policy, which allows exactly the scripts of the page by their hash.

The result is committed in `dist/splyce.js`, so that anyone can deploy without installing anything. Continuous integration
fails when it does not match the sources.
