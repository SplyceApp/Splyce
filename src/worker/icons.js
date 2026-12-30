import { CHAINS } from '../shared/chains.js';

/**
 * Network icons, served from our own domain so that visitors make no third-party request for them.
 * They come from the open-source web3icons pack (MIT). The marks belong to their projects and are used only to
 * identify each network.
 */
const PACK = 'https://cdn.jsdelivr.net/npm/@web3icons/core@4.1.1/dist/svgs/networks/background';

const HEADERS = {
  'content-type': 'image/svg+xml; charset=utf-8',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'",
  'x-content-type-options': 'nosniff',
};

/** Drawn when the pack cannot be reached: the ticker on the color of the network. */
const fallback = ({ coin, color }) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" fill="${color}"/><text x="12" y="15" font-family="system-ui,sans-serif" font-weight="700" font-size="7.5" text-anchor="middle" fill="#fff">${coin}</text></svg>`;

export async function serveIcon(key, ctx) {
  const chain = CHAINS[key];
  const cache = globalThis.caches?.default;
  const cacheKey = new Request(`https://splyce.icons/v2/${key}`);
  const hit = await cache?.match(cacheKey).catch(() => null);
  if (hit) return hit;

  try {
    const response = await fetch(`${PACK}/${chain.icon}.svg.js`, { signal: AbortSignal.timeout(4000) });
    const [svg] = response.ok ? (await response.text()).match(/<svg[\s\S]*<\/svg>/) || [] : [];
    if (!svg) throw new Error('No icon.');
    const icon = new Response(svg, { headers: { ...HEADERS, 'cache-control': 'public, max-age=2592000' } });
    if (cache) ctx.waitUntil(cache.put(cacheKey, icon.clone()).catch(() => {}));
    return icon;
  } catch {
    return new Response(fallback(chain), { headers: { ...HEADERS, 'cache-control': 'no-store' } });
  }
}
