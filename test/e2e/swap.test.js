import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startLocal } from '../../scripts/local.js';
import { openBrowser, openPage } from '../helpers/browser.js';

/** Swaps on the practice network, as a visitor makes them. */

let local;
let browser;
before(async () => {
  [local, browser] = await Promise.all([startLocal(), openBrowser()]);
});
after(async () => {
  await browser.close();
  await local.stop();
});

const open = (path = '/app', options) => openPage(browser, local.url + path, options);
const title = (page, text) =>
  page.waitForFunction(
    (expected) => document.querySelector('#card h2')?.textContent.includes(expected),
    text,
  );

async function settle(page) {
  await page.click('#lock');
  await page.waitForSelector('#card .sweep'); // the wait for the others is visible
  await page.click('#collect');
  await title(page, 'You received');
}

test('a swap from the first click to the receipt', async () => {
  const { page, problems } = await open();
  await page.click('#go');
  await title(page, 'Review and lock');
  await settle(page);
  await page.waitForFunction(() =>
    /the secret matches the hash/.test(document.querySelector('#chk').textContent),
  );
  await page.click('#rc-open');
  assert.match(await page.textContent('#rcd-b'), /Settled/);
  await page.click('#rcd [data-close]');
  await page.click('#new');
  await page.waitForSelector('#amt');
  await page.click('#nav [data-p="activity"]');
  assert.equal(await page.locator('#hist tbody tr').count(), 1);
  assert.deepEqual(problems, []);
});

test('a posted offer waits on screen, then finds someone', async () => {
  const { page, problems } = await open();
  await page.click('#post');
  await title(page, 'Your offer is live');
  await page.waitForFunction(() => /^[1-9]\d* s$/.test(document.querySelector('[data-since]').textContent));
  assert.match(await page.textContent('#w-n'), /Checking \d+ open offers/);

  await page.reload(); // the page comes back to the same offer
  await title(page, 'Your offer is live');
  await title(page, 'Found someone');
  await page.click('#w-go');
  await title(page, 'Review and lock');
  await settle(page);
  assert.deepEqual(problems, []);
});

test('an offer can be cancelled while it waits', async () => {
  const { page } = await open();
  await page.click('#post');
  await title(page, 'Your offer is live');
  await page.click('#w-stop');
  await page.waitForSelector('#amt');
  await page.click('#nav [data-p="book"]');
  await page.waitForFunction(() => /No open offer/.test(document.querySelector('#mine').textContent));
});

test('two people swap through an invite link', async () => {
  const ana = await open();
  await ana.page.fill('#amt', '0.02');
  await ana.page.click('#post');
  await title(ana.page, 'Your offer is live');
  const invite = await ana.page.inputValue('#w-url');

  const bob = await openPage(browser, invite);
  await bob.page.waitForFunction(() => /Trader/.test(document.querySelector('#stage').textContent));
  await bob.page.click('#go');
  await title(bob.page, 'Review and lock');
  await title(ana.page, 'You are next'); // Ana's page opens the swap by itself
  await bob.page.click('#lock');
  await ana.page.click('#lock');
  await bob.page.click('#collect');
  await Promise.all([title(ana.page, 'You received'), title(bob.page, 'You received')]);
  assert.deepEqual([...ana.problems, ...bob.problems], []);
});

test('a no-show refunds everyone', async () => {
  const { page } = await open('/#x');
  await page.click('#noshow');
  await page.waitForSelector('#ns-off');
  await page.click('#go');
  await page.click('#lock');
  await title(page, 'Everyone was refunded');
  assert.match(await page.textContent('#card p'), /never locked.*are back in your wallet/);
});

test('a swap in progress survives a reload', async () => {
  const { page } = await open();
  await page.click('#go');
  await title(page, 'Review and lock');
  await page.reload();
  await title(page, 'Review and lock');
  await settle(page);
});

test('search understands a swap, and the theme is remembered', async () => {
  const { page, problems } = await open();
  await page.waitForSelector('#go');
  await page.keyboard.press('Control+k');
  await page.fill('#pal-i', '0.5 eth to avax');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('#amt')?.value === '0.5');
  assert.match(await page.textContent('#want'), /AVAX/);
  await page.click('#theme');
  await page.reload();
  assert.equal(await page.evaluate(() => document.body.className), 'lt');
  assert.deepEqual(problems, []);
});

test('an offer of the book can be taken', async () => {
  const { page } = await open();
  await page.click('#nav [data-p="book"]');
  await page.click('#grid [data-o]');
  await page.waitForSelector('#go');
  assert.equal(await page.locator('#p-swap').isVisible(), true);
});
