import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, before, test } from 'node:test';
import { CHAIN_KEYS } from '../../src/shared/chains.js';
import { startLocal } from '../../scripts/local.js';
import { Client } from '../helpers/client.js';

/** Pages, files, admin settings, and what happens before the database is connected. */

let local;
before(async () => {
  local = await startLocal();
});
after(() => local.stop());

const get = (path) => fetch(local.url + path, { redirect: 'manual' });
const admin = (path, body, key = 'local') =>
  new Client(local.url).post(`admin/${path}`, body, { 'x-admin-key': key });

test('every page and file answers with the right type', async () => {
  const files = [
    ['/', 'text/html'],
    ['/app', 'text/html'],
    ['/admin', 'text/html'],
    ['/logo.svg', 'image/svg+xml'],
    ['/SplyceLock.sol', 'text/plain'],
    ...CHAIN_KEYS.map((key) => [`/i/${key}.svg`, 'image/svg+xml']),
  ];
  for (const [path, type] of files) {
    const response = await get(path);
    assert.equal(response.status, 200, path);
    assert.ok(response.headers.get('content-type').startsWith(type), path);
    assert.ok((await response.text()).length > 100, path);
  }
  assert.equal((await get('/nothing-here')).status, 302);
  assert.equal((await get('/i/constructor.svg')).status, 302);
});

test('the security policy allows our scripts and nothing else', async () => {
  for (const path of ['/', '/app', '/admin']) {
    const response = await get(path);
    const policy = response.headers.get('content-security-policy');
    const html = await response.text();
    const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(([, code]) => code);
    assert.ok(scripts.length > 0);
    for (const code of scripts) {
      assert.ok(policy.includes(createHash('sha256').update(code).digest('base64')), path);
    }
    assert.doesNotMatch(policy, /script-src[^;]*unsafe/);
    assert.doesNotMatch(html, /\son[a-z]+="/, 'no inline handlers');
  }
});

test('admin settings need the key, and reach the site', async () => {
  await assert.rejects(admin('load', {}, 'wrong'), (error) => error.status === 403);
  await assert.rejects(admin('site', { x: 'javascript:alert(1)' }), (error) => error.status === 400);
  await assert.rejects(admin('site', { github: 'https://example.com/a/b' }), (error) => error.status === 400);
  await admin('site', { github: 'https://github.com/someone/splyce/', x: 'https://x.com/someone' });
  const { site } = await new Client(local.url).state();
  assert.equal(site.github, 'https://github.com/someone/splyce');
  assert.equal(site.x, 'https://x.com/someone');
  assert.equal((await admin('load')).site.github, site.github);
});

test('without a database the site still loads and says what is missing', async () => {
  const bare = await startLocal({ database: false });
  try {
    assert.equal((await fetch(bare.url)).status, 200);
    const { status, data } = await new Client(bare.url).request('state');
    assert.equal(status, 503);
    assert.equal(data.setup, true);
    assert.match(data.error, /D1 binding named DB/);
  } finally {
    await bare.stop();
  }
});
