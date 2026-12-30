import { afterFee, CHAINS, MICRO, STEP_SECONDS } from '../../shared/chains.js';
import { fromHex, randomHex, sha256Hex } from '../../shared/bytes.js';
import { seal } from '../../shared/seal.js';
import { call, ensureAccount } from '../api.js';
import { $, BUSY, esc, icon, onClick, pause, refreshCounters, waitingBar } from '../dom.js';
import { clock, coins, duration } from '../format.js';
import { emit, evmAddress, isOver, networkName, S, storage } from '../store.js';
import { claimCoins, lockCoins, refundCoins } from '../wallet/evm.js';
import { act } from './action.js';
import { setFigure } from './figure.js';
import { showReceipt } from './receipt.js';

/** A swap in progress: follows it on the server, says what happens, and offers the one action that is yours. */

const POLL_MS = { practice: 650, testnet: 4000 };
/** On testnet, one poll out of this many also reads the chains. */
const SYNC_EVERY = 5;
const SECRETS_KEPT = 40;
const TITLE = document.title;

let timer;
let polls = 0;
let drawn = {};
let waitingFor = { key: '', since: 0 };

/* ---------- starting, following and leaving ---------- */

/** Creates the secret in this browser, sends only its hash, and reserves the offers. */
export async function beginSwap(route, min) {
  await ensureAccount();
  const secret = randomHex(32);
  const hash = await sha256Hex(fromHex(secret));
  const kept = { ...storage.get('secrets', {}), [hash]: secret };
  storage.set('secrets', Object.fromEntries(Object.entries(kept).slice(-SECRETS_KEPT)));

  const ring = await call('ring', {
    give: S.give,
    want: S.want,
    amt: Number(S.amt),
    min,
    key: route.key,
    hash,
    noshow: S.noshow,
    addr: evmAddress(),
    offer: S.offer,
  });
  S.noshow = false;
  followSwap(ring);
}

export const startSwap = (route, min) => act('Starting', () => beginSwap(route, min));

export function followSwap(ring) {
  S.ring = ring;
  storage.set('ring', ring.id);
  drawn = {};
  poll();
}

function poll() {
  clearTimeout(timer);
  if (!S.ring) return;
  drawSwap();
  if (isOver(S.ring)) return;
  timer = setTimeout(async () => {
    try {
      const { id, state, net } = S.ring;
      const readChains = net === 'testnet' && state !== 'locking' && ++polls % SYNC_EVERY === 0;
      const ring = readChains ? await call('ring/sync', { ring: id }) : await call(`ring/${id}`);
      if (S.ring?.id === ring.id) S.ring = ring;
      if (isOver(ring)) emit('refresh');
    } catch {
      // the next poll will do
    }
    poll();
  }, POLL_MS[S.ring.net]);
}

export const stopFollowing = () => clearTimeout(timer);

/** Closes the swap on screen and goes back to the ticket. The swap itself stays in the activity. */
export function leaveSwap() {
  stopFollowing();
  S.ring = null;
  S.prefer = null;
  S.offer = null;
  storage.set('ring', null);
  document.title = TITLE;
}

/** Comes back to the swap that was open when the page closed. */
export async function resumeSwap() {
  const id = storage.get('ring', null);
  if (!id || !S.server.me) return false;
  try {
    const ring = await call(`ring/${id}`);
    if (ring.you < 0 || ring.net !== S.net || isOver(ring)) return false;
    followSwap(ring);
    return true;
  } catch {
    return false;
  }
}

/* ---------- what is happening ---------- */

/**
 * Reads a swap from your side.
 *
 * @returns what the card says, the action it offers, and who everyone is waiting for
 */
function readSwap(ring) {
  const live = ring.net === 'testnet';
  const mine = ring.legs[ring.you];
  const incoming = ring.legs[(ring.you + ring.n - 1) % ring.n];
  const next = ring.legs.find((leg) => leg.state === 'wait');
  const view = {
    ring,
    live,
    mine,
    incoming,
    received: afterFee(incoming.amt),
    next,
    missing: ['refunded', 'refunding'].includes(ring.state) ? next : null,
    yourTurn: ring.state === 'locking' && next === mine,
  };
  return Object.assign(view, SITUATIONS[ring.state](view));
}

const give = ({ mine }) => coins(mine.amt, mine.chain);
const get = ({ received, incoming }) => coins(received, incoming.chain);

const SITUATIONS = {
  locking(view) {
    const { ring, mine, next, yourTurn, live } = view;
    if (yourTurn) {
      return {
        title: 'Review and lock',
        text: `You give <b>${give(view)}</b> and receive <b>${get(view)}</b>.`,
        actions: [['lock', `Lock ${give(view)}`], ...(ring.you ? [] : [['cancel', 'Cancel', 'o']])],
      };
    }
    if (!next) return { title: 'Everyone has locked', text: 'One moment.' };
    const waitFor = `${esc(next.name)} to lock on ${esc(networkName(next.chain))}`;
    if (next.i < ring.you) {
      return {
        title: 'You are next',
        text: 'They lock before you do. You will be asked right after.',
        waitFor,
      };
    }
    const limit = live ? ring.t0 + (next.i + 1) * STEP_SECONDS : ring.expire;
    const back = live ? 'back after your deadline' : 'back';
    return {
      title: 'Your coins are locked',
      text: `If someone is still missing at ${clock(limit)}, your ${coins(mine.amt, mine.chain)} come${live ? '' : 's'} ${back}.`,
      waitFor,
    };
  },
  ready(view) {
    const { ring, live, incoming } = view;
    if (ring.you) {
      const leader = esc(ring.legs[0].name);
      return {
        title: 'Everyone has locked',
        text: `${leader} holds the secret and collects first.`,
        waitFor: `${leader} to publish the secret`,
      };
    }
    return {
      title: 'Everyone has locked',
      text: `Collecting publishes the secret, which lets the others collect too.${live ? ` Do it before ${clock(incoming.deadline)}.` : ''}`,
      actions: [['collect', `Collect ${get(view)}`]],
    };
  },
  claiming(view) {
    const { live, incoming } = view;
    if (live && incoming.state === 'locked') {
      return {
        title: 'Your coins are ready',
        text: `Collect before ${clock(incoming.deadline)}. After that they can be taken back.`,
        actions: [['collect', `Collect ${get(view)}`]],
      };
    }
    return {
      title: 'Collecting',
      text: 'The secret is public. Each person opens the lock that pays them.',
      waitFor: 'the other payments to land',
    };
  },
  done(view) {
    const { ring, incoming } = view;
    return {
      title: incoming.state === 'claimed' ? `You received ${get(view)}` : 'This swap is closed',
      text: `It landed on ${esc(networkName(incoming.chain))} and took ${duration(ring.done - ring.t0)}. Nothing crossed a bridge.`,
      actions: [['new', 'New swap']],
    };
  },
  refunding: refundSituation,
  refunded: refundSituation,
  cancelled: () => ({
    title: 'Swap cancelled',
    text: 'Your coins never left your wallet.',
    actions: [['new', 'New swap']],
  }),
};

function refundSituation(view) {
  const { ring, live, mine, missing } = view;
  const who = missing ? `${missing.i === ring.you ? 'You' : esc(missing.name)} never locked. ` : '';
  const again = ['new', 'New swap'];
  if (live && mine.state === 'locked') {
    const open = Date.now() / 1000 >= mine.deadline;
    return {
      title: 'Take your coins back',
      text:
        who +
        (open
          ? `The deadline has passed, so the contract will return ${give(view)}.`
          : `The contract lets you take back ${give(view)} from ${clock(mine.deadline)}.`),
      actions: open ? [['refund', `Take back ${give(view)}`]] : [[...again, 'o']],
    };
  }
  const back =
    mine.state === 'refunded' ? `Your ${give(view)} are back in your wallet.` : 'You had nothing locked.';
  return { title: 'Everyone was refunded', text: who + back, actions: [again] };
}

/** When the current wait began, so that the counter does not restart at every poll. */
function waitingSince(key) {
  if (waitingFor.key !== key) waitingFor = { key, since: Date.now() };
  return waitingFor.since;
}

/* ---------- drawing ---------- */

const fact = (name, value) => `<div><dt>${name}</dt><dd>${value}</dd></div>`;

function cardHtml(view) {
  const { ring, live, mine, incoming, received, title, text, actions = [], waitFor } = view;
  const closed = isOver(ring);
  const button = ([id, label, style = '']) => {
    const busy = S.busy && !style;
    return `<button class="btn ${style}" id="${id}"${S.busy ? ' disabled' : ''}>${busy ? `${esc(S.busy)}${BUSY}` : label}</button>`;
  };
  const wait = waitFor ? waitingBar(`Waiting for ${waitFor}`, waitingSince(ring.id + waitFor)) : '';
  let guarantee = '';
  if (!closed) {
    guarantee =
      live && mine.deadline
        ? fact('Refund opens', clock(mine.deadline))
        : fact('If a party leaves', 'Full refund');
  }
  return `<div class="wh"><b>Swap ${ring.id.slice(0, 8)}</b><span>${closed ? 'Closed' : 'In progress'}</span></div>
    <div class="run bd"><h2>${title}</h2><p>${text}</p>${wait}
    <div class="pair">${actions.map(button).join('')}</div>
    <dl class="facts">
      ${fact('You give', `${coins(mine.amt, mine.chain)} on ${esc(networkName(mine.chain))}`)}
      ${fact('You receive', `${coins(received, incoming.chain)} on ${esc(networkName(incoming.chain))}`)}
      ${fact('Rate, fixed', `1 ${CHAINS[mine.chain].coin} = ${coins((incoming.amt / mine.amt) * MICRO, incoming.chain)}`)}
      ${fact('Fee, 0.1%', coins(incoming.amt - received, incoming.chain))}
      ${fact('Started', clock(ring.t0))}${guarantee}
    </dl></div>`;
}

function legStatus({ ring, next, yourTurn }, leg) {
  if (leg.state === 'locked') return ['Locked', 'on'];
  if (leg.state === 'claimed') return ['Settled', 'ok'];
  if (leg.state === 'refunded') return ['Refunded', ''];
  if (ring.state !== 'locking') return ['Never locked', ''];
  if (leg !== next) return ['Next', ''];
  return yourTurn ? ['Your turn', 'on'] : [`Locking${BUSY}`, 'on'];
}

function sideHtml(view) {
  const { ring, live } = view;
  const settled = ring.legs.filter((leg) => leg.state === 'claimed').length;
  const payments = ring.legs.map((leg) => {
    const [status, style] = legStatus(view, leg);
    const from = leg.i === ring.you ? 'You pay' : `${esc(leg.name)} pays`;
    const to = (leg.i + 1) % ring.n === ring.you ? 'you' : esc(leg.to);
    const tx = leg.end_tx || leg.lock_tx;
    const link =
      live && tx
        ? ` <a href="${CHAINS[leg.chain].test.scan}/tx/${esc(tx)}" target="_blank" rel="noopener">see it</a>`
        : '';
    return `<li>${icon(leg.chain)}<b>${coins(leg.amt, leg.chain)}</b><span class="st ${style}">${status}</span><small>${from} ${to} on ${esc(networkName(leg.chain))}${link}</small></li>`;
  });
  const secret = ring.secret ? `Secret<code>${esc(ring.secret)}</code>` : '';
  const proof = ring.secret
    ? '<p id="chk"></p>'
    : '<p class="mute">The secret stays in the browser that started the swap until everyone has locked.</p>';
  return `<section class="win"><div class="wh"><b>Payments</b><span>${settled} of ${ring.n} settled</span></div><ol class="steps">${payments.join('')}</ol></section>
    <section class="win"><div class="wh"><b>Proof</b>${ring.state === 'done' ? '<button class="lk" id="rc-open">Open receipt</button>' : '<span>One hash for every lock</span>'}</div>
    <div class="proof"><div class="p">${seal(ring.hash)}<div>SHA-256 hash<code>${esc(ring.hash)}</code>${secret}</div></div>${proof}</div></section>`;
}

async function checkSecret({ secret, hash }) {
  const matches = (await sha256Hex(fromHex(secret))) === hash;
  if (!$('chk')) return;
  $('chk').textContent = matches
    ? 'Checked in your browser: the secret matches the hash.'
    : 'The secret does not match the hash.';
}

function drawFigure(view) {
  const { ring, missing, next, yourTurn, waitFor } = view;
  const share = (states) => ring.legs.filter((leg) => states.includes(leg.state)).length / ring.n;
  const locked = ring.legs.filter((leg) => leg.state === 'locked').length;
  const [title, text] = {
    locking: [locked ? `${locked} of ${ring.n} locked` : 'Matched', 'Waiting for every lock'],
    ready: ['All locked', 'One secret opens all'],
    claiming: ['Collecting', 'The secret is public'],
    done: ['Settled', `in ${duration(ring.done - ring.t0)}`],
    refunding: ['Refunding', 'After each deadline'],
    refunded: ['Refunded', 'Every coin went back'],
    cancelled: ['Cancelled', 'Nothing was locked'],
  }[ring.state];
  setFigure({
    title,
    text,
    legs: ring.legs,
    people: ring.legs.map((leg) => ({
      name: leg === missing ? 'Never locked' : leg.name,
      you: leg.i === ring.you,
      gone: leg === missing,
    })),
    active: ring.state === 'locking' && !yourTurn && waitFor ? next.i : -1,
    steps: [1, share(['locked', 'claimed']), share(['claimed']), Number(ring.state === 'done')],
  });
}

export function drawSwap() {
  const { ring } = S;
  const view = readSwap(ring);
  drawFigure(view);

  const card = cardHtml(view);
  if (drawn.card !== card || !$('card').querySelector('.run')) $('card').innerHTML = drawn.card = card;
  const side = sideHtml(view);
  if (drawn.side !== side || !$('side').querySelector('.proof')) {
    $('side').className = 'low';
    $('side').innerHTML = drawn.side = side;
    onClick('rc-open', () => showReceipt(S.ring));
    if (ring.secret) checkSecret(ring);
  }
  refreshCounters();

  onClick('new', () => {
    leaveSwap();
    emit('card');
    emit('refresh');
  });
  onClick('cancel', () =>
    act('Cancelling', async () => {
      await call('ring/cancel', { ring: ring.id });
      leaveSwap();
    }),
  );
  onClick('lock', () => act(view.live ? 'Confirm in your wallet' : 'Locking', () => lock(view)));
  onClick('collect', () => act(view.live ? 'Confirm in your wallet' : 'Collecting', () => collect(view)));
  onClick('refund', () => act('Confirm in your wallet', () => refund(view)));
  document.title = view.yourTurn || $('collect') ? 'Your turn | Splyce' : TITLE;
}

/* ---------- actions ---------- */

function setBusy(label) {
  S.busy = label;
  drawSwap();
}

async function lock({ ring, live, mine }) {
  if (!live) {
    S.ring = await call('ring/lock', { ring: ring.id });
    return;
  }
  // the hash of a sent transaction is kept, so that a reload never locks twice
  const key = `tx.${ring.id}`;
  const tx = storage.get(key, null) || (await lockCoins(S.server.contracts[mine.chain], ring, mine));
  storage.set(key, tx);
  setBusy(`Waiting for ${networkName(mine.chain)}`);
  for (let tries = 0; tries < 60; tries++) {
    try {
      const answer = await call('ring/lock', { ring: ring.id, tx });
      if (!answer.pending) {
        S.ring = answer;
        return;
      }
    } catch (error) {
      if (error.status !== 502) {
        storage.set(key, null);
        throw error;
      }
    }
    await pause(3000);
  }
  throw new Error('Still waiting for the chain. Lock again to check the same transaction.');
}

async function collect({ ring, live, incoming }) {
  const secret = ring.secret || storage.get('secrets', {})[ring.hash];
  if (!secret) {
    throw new Error('The secret is not in this browser. Open the swap in the browser that started it.');
  }
  if (!live) {
    S.ring = await call('ring/collect', { ring: ring.id, secret });
    return;
  }
  await claimCoins(S.server.contracts[incoming.chain], incoming, secret);
  await waitForLeg(incoming.i, 'claimed');
}

async function refund({ mine }) {
  await refundCoins(S.server.contracts[mine.chain], mine);
  await waitForLeg(mine.i, 'refunded');
}

async function waitForLeg(i, state) {
  setBusy('Waiting for the chain');
  for (let tries = 0; tries < 40; tries++) {
    await pause(2500);
    S.ring = await call('ring/sync', { ring: S.ring.id }).catch(() => S.ring);
    if (S.ring.legs[i].state === state) return;
  }
  throw new Error('The transaction is taking a while. This page keeps checking.');
}
