import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startLocal } from '../../scripts/local.js';
import { openBrowser, openPage } from '../helpers/browser.js';
import { Client } from '../helpers/client.js';

/** The home page in a real browser. */

let local;
let browser;
before(async () => {
  [local, browser] = await Promise.all([startLocal(), openBrowser()]);
});
after(async () => {
  await browser.close();
  await local.stop();
});

const loaded = (page) => page.waitForFunction(() => document.querySelector('#m-offers').textContent !== '–');

test('the opening plays once per session, and any gesture skips it', async () => {
  const { page, problems } = await openPage(browser, local.url);
  const isOver = () => page.evaluate(() => document.documentElement.classList.contains('ready'));
  assert.equal(await isOver(), false);
  await page.mouse.wheel(0, 100);
  await page.waitForFunction(() => document.documentElement.classList.contains('ready'));
  assert.equal(await page.locator('#intro').isVisible(), false);
  await page.reload();
  assert.equal(await isOver(), true);
  assert.deepEqual(problems, []);
});

test('with reduced motion the page is simply there', async () => {
  const { page, problems } = await openPage(browser, local.url, { reducedMotion: 'reduce' });
  assert.equal(await page.locator('#intro').isVisible(), false);
  await loaded(page);
  await page.click('.hero [data-go="app"]');
  await page.waitForSelector('#go');
  assert.deepEqual(problems, []);
});

test('nothing overflows, from a phone to a large screen', async () => {
  for (const width of [360, 390, 768, 1024, 1280, 1440, 1920]) {
    const { page, problems } = await openPage(browser, `${local.url}/#x`, { width });
    await loaded(page);
    for (const count of [2, 3, 4]) {
      await page.click(`#pp-n [data-n="${count}"]`);
      const cards = await page.locator('#pp .per').evaluateAll((elements) => {
        const panel = document.querySelector('#pp').getBoundingClientRect();
        return elements.map((element) => {
          const box = element.getBoundingClientRect();
          return box.left >= panel.left && box.right <= panel.right && box.bottom <= panel.bottom;
        });
      });
      assert.deepEqual(cards, Array(count).fill(true), `${count} people at ${width}`);
    }
    const extra = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.equal(extra, 0, `at ${width}`);
    assert.deepEqual(problems, []);
    await page.context().close();
  }
});

test('the nine networks are shown in color, and pick the coin to receive', async () => {
  const { page } = await openPage(browser, `${local.url}/#x`);
  await loaded(page);
  assert.equal(await page.locator('#chs button').count(), 9);
  const painted = await page
    .locator('#chs img')
    .evaluateAll((images) => images.every((image) => image.complete && image.naturalWidth > 0));
  assert.ok(painted);
  await page.click('#chs [data-k="avax"]');
  await page.waitForFunction(() => document.querySelector('#hs-want').textContent.includes('AVAX'));
  assert.ok((await page.textContent('.per.you')).includes('AVAX'));
});

test('the swap written on the home page opens in the app', async () => {
  const { page, problems } = await openPage(browser, `${local.url}/#x`);
  await loaded(page);
  await page.fill('#hs-amt', '0.03');
  await page.click('#chs [data-k="sui"]');
  await page.waitForFunction(() => /SUI/.test(document.querySelector('#hs-want').textContent));
  await page.click('#hgo');
  await page.waitForSelector('#go');
  assert.equal(new URL(page.url()).pathname, '/app');
  assert.equal(await page.inputValue('#amt'), '0.03');
  assert.match(await page.textContent('#want'), /SUI/);
  await page.goBack();
  await page.waitForSelector('#hero');
  assert.equal(await page.locator('#hero').isVisible(), true);
  assert.deepEqual(problems, []);
});

test('the site only says the project is open source once its repository is public', async () => {
  const github = 'https://github.com/someone/splyce';
  const before = await openPage(browser, `${local.url}/#x`);
  await loaded(before.page);
  assert.equal(await before.page.locator('[data-github]:visible').count(), 0);
  assert.equal(await before.page.textContent('#os-h'), 'The lock is open source');

  await new Client(local.url).post('admin/site', { github }, { 'x-admin-key': 'local' });
  const later = await openPage(browser, `${local.url}/#x`);
  await loaded(later.page);
  await later.page.waitForSelector('[data-github]:visible');
  assert.equal(await later.page.getAttribute('[data-github]', 'href'), github);
  assert.match(await later.page.textContent('#os-p'), /everything is on GitHub/);
});
