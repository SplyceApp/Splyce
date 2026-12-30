import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

/** A real browser for the end-to-end tests. CHROME_PATH points to the browser when it is not in a usual place. */

const PLACES = [
  process.env.CHROME_PATH,
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];

export async function openBrowser() {
  return chromium.launch({
    executablePath: PLACES.find((place) => place && existsSync(place)),
    // software rendering, so that the WebGL scenes also run on machines without a graphics card
    args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
}

/**
 * Opens a page and records everything that goes wrong on it.
 *
 * @returns {Promise<{page: import('playwright-core').Page, problems: string[]}>}
 */
export async function openPage(browser, url, { width = 1440, height = 900, wallets = [], ...options } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, ...options });
  // fonts come from the installed packages, so that tests work offline
  await context.route(/cdn\.jsdelivr\.net/, async (route) => {
    const file = new URL(route.request().url()).pathname.replace(/^\/npm\//, '').replace(/(.)@\d[^/]*/, '$1');
    await route.fulfill({
      body: await readFile(new URL(`../../node_modules/${file}`, import.meta.url)),
      contentType: 'font/woff2',
      headers: { 'access-control-allow-origin': '*' },
    });
  });
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (error) => problems.push(error.stack));
  page.on('console', (message) => {
    const expected = /GL Driver|status of 4(00|01|09|10)/.test(message.text());
    if (['error', 'warning'].includes(message.type()) && !expected) problems.push(message.text());
  });
  for (const wallet of wallets) await wallet(page);
  await page.goto(url);
  return { page, problems };
}
