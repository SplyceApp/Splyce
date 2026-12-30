# Contributing

Thank you for looking under the hood. Small fixes can go straight to a pull request. For anything larger, open an issue
first so that we agree on the direction.

## Setup

```sh
npm install
npm run dev
```

`npm run dev -- --chains` also starts two local chains with the ids of Base Sepolia and Arbitrum Sepolia. To use them from
a real wallet, set their RPC to the addresses printed in the terminal, then deploy the contract from `/admin`.

Node 22 or later. The browser tests need Chrome or Chromium; set `CHROME_PATH` if it is not found.

## Before you open a pull request

```sh
npm run format      # Prettier
npm run lint
npm test
npm run test:e2e    # when you touched the site
npm run build       # commit the new dist/splyce.js with your change
```

If you change the contract, run `npm run contract` and commit the artifact as well. Continuous integration rebuilds both
files and refuses a pull request when they do not match.

## What we care about

- **Say only what is true.** Copy, documentation and numbers describe what the code does today. Planned work is called
  planned, bots are called bots, and sample data is labelled.
- **Keep the promise.** A change to matching, swaps or the contract needs a test that would fail without it.
- **Existing databases keep working.** People update by pasting a new file, so tables can be added and not altered.
- **Few dependencies.** Two small audited libraries run in production. A third needs a strong reason.
- Plain modules, short functions, and comments that explain why.
