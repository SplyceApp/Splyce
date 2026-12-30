import { CHAINS } from '../shared/chains.js';
import LOCK_SOURCE from '../../contracts/SplyceLock.sol';
import LOGO from '../assets/logo.svg';
import MARK_DARK from '../assets/mark-dark.svg';
import MARK from '../assets/mark.svg';
import ADMIN_PAGE from 'page:admin';
import SITE_PAGE from 'page:client';
import { handleApi } from './api.js';
import { json } from './http.js';
import { serveIcon } from './icons.js';
import { serveReceipt } from './receipt.js';

/** Entry point of the Worker: the site, the API and a few files, all from one script. */

const page = ({ html, csp }) =>
  new Response(html, {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-cache',
      'content-security-policy': csp,
      'x-frame-options': 'DENY',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'strict-origin-when-cross-origin',
      'permissions-policy': 'camera=(), microphone=(), geolocation=()',
    },
  });

const file = (body, type) =>
  new Response(body, {
    headers: {
      'content-type': `${type}; charset=utf-8`,
      'cache-control': 'public, max-age=3600',
      'x-content-type-options': 'nosniff',
    },
  });

const FILES = {
  '/logo.svg': [LOGO, 'image/svg+xml'],
  '/favicon.svg': [LOGO, 'image/svg+xml'],
  '/favicon.ico': [LOGO, 'image/svg+xml'],
  '/mark.svg': [MARK, 'image/svg+xml'],
  '/mark-dark.svg': [MARK_DARK, 'image/svg+xml'],
  '/SplyceLock.sol': [LOCK_SOURCE, 'text/plain'],
};

const APP_PAGE = { ...SITE_PAGE, html: SITE_PAGE.html.replace('data-view="home"', 'data-view="app"') };

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const { pathname } = url;

    if (pathname.startsWith('/api/')) {
      return request.method === 'OPTIONS' ? json({}) : handleApi(request, env, url);
    }
    if (Object.hasOwn(FILES, pathname)) return file(...FILES[pathname]);

    const icon = pathname.match(/^\/i\/(\w+)\.svg$/)?.[1];
    if (icon && Object.hasOwn(CHAINS, icon)) return serveIcon(icon, ctx);

    const receipt = pathname.match(/^\/receipt\/([0-9a-f]{8,64})\.svg$/)?.[1];
    if (receipt && env.DB) return serveReceipt(env, receipt);

    if (pathname === '/admin') return page(ADMIN_PAGE);
    if (pathname === '/app') return page(APP_PAGE);
    if (pathname === '/') return page(SITE_PAGE);
    return Response.redirect(`${url.origin}/`, 302);
  },
};
