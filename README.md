# Splyce

Swap native coins directly with other people, across blockchains. Everyone gets paid, or everyone gets refunded.

![The Splyce home page](docs/images/home.png)

You have Bitcoin and want Solana. Someone else has Solana and wants Bitcoin. Splyce finds that person, or a circle of
up to four people whose wishes fit together, and links their payments with one hash. No bridge, no pool, no wrapped
coin, and nobody holds the money in between.

> **Status: working prototype.** The site runs a practice network with play balances, and real contracts on EVM
> testnets. The contract has not been audited. Do not use it with coins that have value.

## How a swap works

Three people who cannot trade two by two can still close a circle:

```mermaid
sequenceDiagram
    participant You
    participant Mina
    participant Theo
    Note over You: creates a secret, shares only its hash
    You->>Mina: locks BTC for Mina, longest deadline
    Mina->>Theo: locks ETH for Theo
    Theo->>You: locks SOL for You, shortest deadline
    Note over You,Theo: every lock opens with the same secret
    You-->>Theo: collects the SOL, which publishes the secret
    Theo-->>Mina: collects the ETH with it
    Mina-->>You: collects the BTC with it
```

If someone never locks, the secret is never shown, the deadlines pass, and each lock pays its sender back. The
contract knows two exits only: the receiver with the secret, or the sender after the deadline. There is no owner
function that touches locked coins.

The reasoning, the order of the deadlines and the known limits are in [docs/protocol.md](docs/protocol.md).

![A swap in progress in the app, waiting for the other person to lock](docs/images/swap.png)

## What is real today

| Part                           | State                                                                                  |
| ------------------------------ | -------------------------------------------------------------------------------------- |
| Matching, 2 to 4 people        | Works on nine networks in practice mode                                                |
| Practice network               | Play balances in a database, same rules as the contract. Makers are bots, and labelled |
| Lock contract                  | Written and tested, for six EVM testnets. Each site deploys its own from `/admin`      |
| Bitcoin, Solana and Sui        | Practice only. Each needs its own lock program, which does not exist yet               |
| Wallets                        | Optional. Ethereum wallets swap on testnet, Ethereum and Solana wallets can sign in    |
| Audit, mainnet                 | None                                                                                   |
| $SPLYCE token, bonded watchers | Planned. Nothing in this repository depends on them                                    |

## Run it

You need Node 22 or later.

```sh
npm install
npm run dev               # http://localhost:8787, practice network
npm run dev -- --chains   # the same, with two local EVM chains for the contract
```

The admin page is at `/admin`, and the local admin key is `local`.

To put it online, paste [`dist/splyce.js`](dist/splyce.js) in a Cloudflare Worker and connect a D1 database. The whole
product is that one file. [docs/deploy.md](docs/deploy.md) goes through it step by step, without a terminal.

## Tests

```sh
npm run lint
npm test             # matching, signatures, contract, API
npm run test:e2e     # the site in Chrome, wallets included
```

The contract runs on a local EVM ([Anvil](https://getfoundry.sh)), the API on the Workers runtime
([Miniflare](https://github.com/cloudflare/workers-sdk/tree/main/packages/miniflare)) with a real D1 database, and the
browser tests swap between two wallets on two chains. Continuous integration also checks that `dist/splyce.js` and
the contract artifact are exactly what the sources produce.

## Find your way around

```
contracts/      SplyceLock.sol and its compiled artifact
src/shared/     chains, constants and helpers used on both sides
src/worker/     the Cloudflare Worker: matching, swaps, accounts, API
src/client/     the site: home page, app, wallets, WebGL rendering
src/admin/      the page that deploys contracts and sets the links
scripts/        build, local server, contract compiler
test/           unit, contract, API and browser tests
docs/           protocol, architecture, API, deployment
```

There is no framework: plain JavaScript modules, bundled with esbuild. The only runtime dependencies are
[@noble/curves](https://github.com/paulmillr/noble-curves) and [@noble/hashes](https://github.com/paulmillr/noble-hashes),
used to check wallet signatures. [docs/architecture.md](docs/architecture.md) explains how the pieces fit, and
[docs/api.md](docs/api.md) lists every endpoint.

## Contributing

Issues and pull requests are welcome: start with [CONTRIBUTING.md](CONTRIBUTING.md). For anything that could put coins
at risk, follow [SECURITY.md](SECURITY.md) instead of opening an issue.

## Credits

Network icons come from [web3icons](https://github.com/0xa3k5/web3icons) (MIT); the marks belong to their projects.
Typefaces: [Funnel Display](https://fonts.google.com/specimen/Funnel+Display) and
[Geist](https://vercel.com/font) (SIL Open Font License).

## Licence

[MIT](LICENSE)
