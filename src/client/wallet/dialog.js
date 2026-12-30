import { act } from '../app/action.js';
import { avatar } from '../avatar.js';
import { $, copy, esc, icon, onClick, toast } from '../dom.js';
import { amount, shortAddress } from '../format.js';
import { emit, networkName, S } from '../store.js';
import { connectWallet, disconnectWallet, isLinked, signIn, signOut } from './connect.js';
import { wallets } from './discover.js';

/** The wallet dialog: pick a wallet, then see what it holds and what it can do. */

const KIND = { evm: 'Ethereum', solana: 'Solana' };
const isPhone = () => matchMedia('(pointer: coarse)').matches;

/** On a phone, wallets live in their own browser. These links open the page there. */
function mobileLinks() {
  const page = `${location.origin}/app`;
  return [
    ['MetaMask', 'Ethereum', `https://link.metamask.io/dapp/${location.host}/app`],
    [
      'Phantom',
      'Solana and Ethereum',
      `https://phantom.app/ul/browse/${encodeURIComponent(page)}?ref=${encodeURIComponent(location.origin)}`,
    ],
  ];
}
const INSTALL_LINKS = [
  ['MetaMask', 'Ethereum', 'https://metamask.io/download/'],
  ['Phantom', 'Solana and Ethereum', 'https://phantom.com/download'],
];

const linkRow = ([name, kind, url], action) =>
  `<a href="${url}" target="_blank" rel="noopener">${avatar(name)}<span><b>${name}</b> <small>${kind}</small></span><small>${action}</small></a>`;

function chooserHtml() {
  const intro =
    '<div class="wd" style="padding-bottom:8px"><p>Optional in practice mode. A wallet lets you swap on testnet, and keeps your practice account when you change device.</p></div>';
  if (wallets.size) {
    const rows = [...wallets.values()].map(
      (wallet) =>
        `<button data-w="${esc(wallet.id)}">${wallet.icon ? `<img src="${esc(wallet.icon)}" alt="">` : avatar(wallet.name)}<span><b>${esc(wallet.name)}</b></span><small>${KIND[wallet.kind]}</small></button>`,
    );
    return `${intro}<div class="wl">${rows.join('')}</div>`;
  }
  const phone = isPhone();
  const links = phone ? mobileLinks() : INSTALL_LINKS;
  const hint = phone
    ? 'Open Splyce inside your wallet app:'
    : 'No wallet found in this browser. Install one, then reload this page:';
  return `${intro}<div class="wd" style="padding-block:0"><p>${hint}</p></div><div class="wl">${links.map((link) => linkRow(link, phone ? 'Open' : 'Install')).join('')}</div>`;
}

function balancesHtml() {
  if (S.wallet.kind !== 'evm') {
    return '<p style="margin-top:14px">Solana has no lock program yet, so this wallet can sign you in but not swap on testnet.</p>';
  }
  const rows = Object.entries(S.walletBalances).map(
    ([key, micro]) =>
      `<div><dt>${icon(key)}${esc(S.net === 'testnet' ? networkName(key) : `${networkName(key)} testnet`)}</dt><dd>${micro === null ? 'No answer' : amount(micro)}</dd></div>`,
  );
  return rows.length ? `<dl class="facts">${rows.join('')}</dl>` : '';
}

function accountHtml() {
  const name = S.server?.me?.name;
  if (isLinked()) {
    return `<p>Practice account <b style="color:var(--fg)">${esc(name)}</b> is saved to this wallet. Sign in with it on any device to find your balances and swaps.</p>
      <div class="pair act2"><button class="btn o" id="wal-out">Sign out</button><button class="btn o" id="wal-off">Disconnect</button></div>`;
  }
  return `<p>Sign a free message to save your practice account to this wallet, or to open the one it already has. No transaction is sent.</p>
    <div class="pair act2"><button class="btn" id="wal-in"${S.busy ? ' disabled' : ''}>${S.busy ? esc(S.busy) : 'Sign in'}</button><button class="btn o" id="wal-off">Disconnect</button></div>`;
}

function connectedHtml() {
  const { name, kind, address } = S.wallet;
  return `<div class="wd"><div class="wid">${avatar(address)}<span><b>${esc(shortAddress(address))}</b><small>${esc(name)}, ${KIND[kind]}</small></span><button class="btn o s" id="wal-copy">Copy</button></div>
    ${accountHtml()}${balancesHtml()}</div>`;
}

export function drawWalletDialog() {
  if (!$('wal').open) return;
  $('wal-h').textContent = S.wallet ? 'Your wallet' : 'Connect a wallet';
  $('wal-b').innerHTML = S.wallet ? connectedHtml() : chooserHtml();

  for (const button of $('wal-b').querySelectorAll('[data-w]')) {
    button.onclick = () =>
      connectWallet(button.dataset.w).catch((error) =>
        toast(error.code === 4001 ? 'You declined in your wallet.' : 'The wallet was not connected.'),
      );
  }
  onClick('wal-copy', () => copy(S.wallet.address, 'Address copied.'));
  onClick('wal-off', disconnectWallet);
  onClick('wal-in', () =>
    act('Sign in your wallet', async () => {
      const { name, restored } = await signIn();
      toast(restored ? `Welcome back, ${name}.` : `${name} is now saved to this wallet.`);
      emit('account');
    }),
  );
  onClick('wal-out', async () => {
    await signOut();
    disconnectWallet();
    $('wal').close();
    toast('Signed out. Sign in with the same wallet to come back.');
    emit('account');
  });
}

export function openWalletDialog() {
  if (!$('wal').open) $('wal').showModal();
  drawWalletDialog();
}

/** The button of the sidebar: "Connect wallet", or the face and address of the connected one. */
export function drawWalletButton() {
  const { wallet } = S;
  $('who').innerHTML = wallet
    ? `${avatar(wallet.address)}${esc(shortAddress(wallet.address))}`
    : '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M3 5h12v9H3zM3 5l9-2v2M12 9.5h3"/></svg>Connect wallet';
  $('who').setAttribute('aria-label', wallet ? `Wallet ${shortAddress(wallet.address)}` : 'Connect wallet');
}
