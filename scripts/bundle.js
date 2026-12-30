import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

/** Turns the source tree into one Worker script, with the site inside. */

const path = (relative) => fileURLToPath(new URL(`../${relative}`, import.meta.url));
const TARGET = ['es2022', 'chrome111', 'firefox113', 'safari16.4'];
const LOADERS = { '.sol': 'text', '.svg': 'text' };

const BANNER = `// Splyce: one-file Cloudflare Worker (site, API and D1 database).
// This file is generated from the sources by \`npm run build\`. Do not edit it by hand.
//
// To run it from the Cloudflare dashboard:
//   1. Create a Worker, paste this file and deploy.
//   2. Settings > Bindings: add a D1 database named DB. Tables are created on the first visit.
//   3. Settings > Variables and secrets: add a secret named ADMIN_KEY, the password of /admin.
// Optional: your own RPC per testnet, in RPC_ETH, RPC_BASE, RPC_ARB, RPC_RH, RPC_BNB and RPC_AVAX.
`;

/** Scripts allowed by the content security policy: ours, by hash, and Cloudflare's own page analytics. */
const policy = (scripts) =>
  [
    "default-src 'none'",
    `script-src ${scripts.map((script) => `'sha256-${createHash('sha256').update(script).digest('base64')}'`).join(' ')} https://static.cloudflareinsights.com`,
    "style-src 'unsafe-inline'",
    "img-src 'self' data:",
    'font-src https://cdn.jsdelivr.net',
    "connect-src 'self' https://cloudflareinsights.com",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');

async function bundleText(entry, define, options = {}) {
  const result = await esbuild.build({
    entryPoints: [path(entry)],
    bundle: true,
    minify: true,
    write: false,
    format: entry.endsWith('.js') ? 'iife' : undefined,
    target: TARGET,
    loader: LOADERS,
    external: ['https://*'],
    legalComments: 'none',
    charset: 'utf8',
    define,
    ...options,
  });
  return result.outputFiles[0].text.trim();
}

/** Puts styles and scripts into a page, and computes the policy that allows exactly those scripts. */
async function buildPage(folder, { styles, script, head }, define) {
  const scripts = [];
  const inline = async (entry) => {
    const code = (await bundleText(`${folder}/${entry}`, define)).replaceAll('</script', '<\\/script');
    scripts.push(code);
    return code;
  };
  const parts = {
    HEAD: head && (await inline(head)),
    STYLES: await bundleText(`${folder}/${styles}`, define),
    SCRIPT: await inline(script),
  };
  let html = await readFile(path(`${folder}/index.html`), 'utf8');
  html = html.replace(/\n\s+/g, '\n');
  for (const [name, code] of Object.entries(parts)) {
    // the hash covers everything between the tags, so nothing else may stay there
    if (code) html = html.replace(new RegExp(`\\s*/\\* %${name}% \\*/\\s*`), () => code);
  }
  return { html, csp: policy(scripts) };
}

const PAGES = {
  'page:client': ['src/client', { styles: 'styles/index.css', script: 'main.js', head: 'head.js' }],
  'page:admin': ['src/admin', { styles: 'admin.css', script: 'admin.js' }],
};

const pages = (define) => ({
  name: 'pages',
  setup(build) {
    build.onResolve({ filter: /^page:/ }, (args) => ({ path: args.path, namespace: 'page' }));
    build.onLoad({ filter: /.*/, namespace: 'page' }, async (args) => ({
      contents: JSON.stringify(await buildPage(...PAGES[args.path], define)),
      loader: 'json',
    }));
  },
});

/**
 * @param {object} [options]
 * @param {number} [options.step] seconds between two deadlines. Tests use a few seconds instead of half an hour.
 * @returns {Promise<string>} the Worker script
 */
export async function bundle({ step = 1800 } = {}) {
  const define = { __STEP_SECONDS__: String(step) };
  const result = await esbuild.build({
    entryPoints: [path('src/worker/index.js')],
    bundle: true,
    write: false,
    format: 'esm',
    target: 'es2022',
    loader: LOADERS,
    legalComments: 'inline',
    charset: 'utf8',
    banner: { js: BANNER },
    define,
    plugins: [pages(define)],
  });
  return result.outputFiles[0].text;
}
