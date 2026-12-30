import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { rpc, startLocal } from '../../scripts/local.js';
import { openBrowser, openPage } from '../helpers/browser.js';
import { solanaKey } from '../helpers/keys.js';
import { evmWallet, solanaWallet } from '../helpers/wallets.js';

/** Wallets in the browser: signing in, opening testnet from the admin page, and swapping with real contracts. */

const solana = solanaKey();
let local;
let browser;
let accounts;
before(async () => {
  [local, browser] = await Promise.all([startLocal({ step: 12, chains: ['base', 'arb'] }), openBrowser()]);
  accounts = await rpc(local.rpc.base, 'eth_accounts');
});
after(async () => {
  await browser.close();
  await local.stop();
});

const open = (path, ...wallets) => openPage(browser, local.url + path, { wallets });
const title = (page, text) =>
  page.waitForFunction(
    (expected) => document.querySelector('#card h2')?.textContent.includes(expected),
    text,
  );
const says = (page, text) =>
  page.waitForFunction((expected) => document.querySelector('#toast').textContent.includes(expected), text);

const balance = async (key, address) =>
  BigInt(await rpc(local.rpc[key], 'eth_getBalance', [address, 'latest']));

async function connect(page, name) {
  await page.click('#who');
  await page.click(`#wal-b button:has-text("${name}")`);
  await page.waitForSelector('#wal-copy');
}

for (const [kind, name, wallet] of [
  ['Ethereum', 'Test Wallet', () => evmWallet(local.rpc, accounts[5])],
  ['Solana', 'Test Solana', () => solanaWallet(solana)],
]) {
  test(`${kind}: signing in saves the practice account, and opens it in another browser`, async () => {
    const first = await open('/app', wallet());
    await first.page.click('#go');
    await title(first.page, 'Review and lock');
    await connect(first.page, name);
    await first.page.click('#wal-in');
    await says(first.page, 'is now saved to this wallet');
    await first.page.waitForSelector('#wal-out');
    await title(first.page, 'Review and lock'); // the swap in progress is still there

    const second = await open('/app', wallet());
    await second.page.waitForSelector('#go');
    await connect(second.page, name);
    await second.page.click('#wal-in');
    await says(second.page, 'Welcome back');
    await second.page.click('#wal [data-close]');
    await second.page.click('#nav [data-p="activity"]');
    await second.page.waitForSelector('#hist tbody tr');

    await second.page.click('#who');
    await second.page.click('#wal-out');
    await says(second.page, 'Signed out');
    assert.match(await second.page.textContent('#who'), /Connect wallet/);
    assert.deepEqual([...first.problems, ...second.problems], []);
  });
}
test('the connected wallet comes back after a reload', async () => {
  const { page } = await open('/app', evmWallet(local.rpc, accounts[6]));
  await page.waitForSelector('#go');
  await connect(page, 'Test Wallet');
  await page.reload();
  await page.waitForFunction(() => /0x/.test(document.querySelector('#who').textContent));
  await page.click('#who');
  await page.click('#wal-off');
  await page.waitForSelector('#wal-b [data-w]');
});

async function openTestnet(account) {
  const visitor = await open('/app', evmWallet(local.rpc, account));
  const { page } = visitor;
  await page.click('#nets [data-net="testnet"]');
  await page.click('#go'); // "Connect wallet"
  await page.click('#wal-b button:has-text("Test Wallet")');
  await page.click('#wal [data-close]');
  await page.waitForFunction(() => /Balance/.test(document.querySelector('#card').textContent));
  return visitor;
}

test('testnet: the owner deploys the lock, then two wallets swap', async () => {
  const admin = await open('/admin', evmWallet(local.rpc, accounts[0]));
  await admin.page.fill('#key', 'local');
  await admin.page.keyboard.press('Enter');
  for (const name of ['Base Sepolia', 'Arbitrum Sepolia']) {
    const row = admin.page.locator('.row', { hasText: name });
    await row.locator('button').click();
    await row.getByText('Deploy again').waitFor({ timeout: 60_000 });
  }
  assert.deepEqual(admin.problems, []);

  const ana = await openTestnet(accounts[1]);
  const bob = await openTestnet(accounts[2]);

  await ana.page.fill('#amt', '0.5');
  await ana.page.click('#post');
  await title(ana.page, 'Your offer is live');
  await bob.page.goto(await ana.page.inputValue('#w-url'));
  await bob.page.click('#go');
  await title(bob.page, 'Review and lock');

  const received = async (key, address) =>
    BigInt(await rpc(local.rpc[key], 'eth_getBalance', [address, 'latest']));
  const before = await received('base', accounts[2]);
  await bob.page.click('#lock');
  await ana.page.click('#lock', { timeout: 60_000 });
  await bob.page.click('#collect', { timeout: 60_000 });
  await ana.page.click('#collect', { timeout: 60_000 });
  await Promise.all([title(ana.page, 'You received'), title(bob.page, 'You received')]);
  const gained = (await balance('base', accounts[2])) - before;
  assert.ok(gained > 499_000n * 10n ** 12n && gained < 499_600n * 10n ** 12n, String(gained));
  assert.deepEqual([...ana.problems, ...bob.problems], []);
});

test('testnet: when the other side never locks, the wallet takes the coins back', async () => {
  const ana = await openTestnet(accounts[3]);
  const bob = await openTestnet(accounts[4]);
  await ana.page.fill('#amt', '0.4');
  await ana.page.click('#post');
  await title(ana.page, 'Your offer is live');
  await bob.page.goto(await ana.page.inputValue('#w-url'));
  await bob.page.click('#go');
  await bob.page.click('#lock');
  await title(bob.page, 'Your coins are locked');

  const before = await balance('arb', accounts[4]);
  await title(bob.page, 'Take your coins back');
  await bob.page.click('#refund', { timeout: 90_000 });
  await bob.page.waitForFunction(() =>
    /are back in your wallet/.test(document.querySelector('#card').textContent),
  );
  assert.ok((await balance('arb', accounts[4])) - before > 399_000n * 10n ** 12n);
  assert.deepEqual([...ana.problems, ...bob.problems], []);
});
