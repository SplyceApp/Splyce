import LOCK_SOURCE from '../../../contracts/SplyceLock.sol';
import { CHAIN_KEYS } from '../../shared/chains.js';
import { $, copy, esc } from '../dom.js';

/** The API section and the contract reader. */

const ENDPOINTS = [
  ['POST', '/api/account', 'New account and token'],
  ['GET', '/api/state', 'Book, prices, your swaps'],
  ['GET', '/api/quote', 'Every route that fits'],
  ['POST', '/api/offer', 'Post an open offer'],
  ['POST', '/api/ring', 'Start a swap'],
  ['POST', '/api/ring/lock', 'Lock your payment'],
  ['POST', '/api/ring/collect', 'Publish the secret'],
  ['GET', '/api/ring/ID', 'State of a swap'],
];

const examples = (origin) => ({
  'New account': `curl -X POST ${origin}/api/account

# {"token":"...","name":"Trader 7F3A"}
# Send it with every call that trades:
# Authorization: Bearer TOKEN`,
  Quote: `curl "${origin}/api/quote?give=btc&want=sol&amt=0.05"

# rings: every way to close the circle, best first
# key: the ring to start
# coins: ${CHAIN_KEYS.join(', ')}`,
  'Start and lock': `# hash = SHA-256 of 32 random bytes you keep secret
curl -X POST ${origin}/api/ring \\
  -H "Authorization: Bearer TOKEN" \\
  -d '{"give":"btc","want":"sol","amt":0.05,
       "key":"KEY","hash":"HASH"}'

curl -X POST ${origin}/api/ring/lock \\
  -H "Authorization: Bearer TOKEN" -d '{"ring":"ID"}'`,
  Collect: `# poll until "state" is "ready"
curl ${origin}/api/ring/ID

curl -X POST ${origin}/api/ring/collect \\
  -H "Authorization: Bearer TOKEN" \\
  -d '{"ring":"ID","secret":"SECRET"}'`,
});

const FUNCTIONS = {
  claim:
    'Pays the receiver, and only the receiver. Whoever sends the secret, the coins go to the address set when they were locked.',
  refund:
    'Pays the sender back, and only the sender. It works once the deadline has passed, and never before.',
  lock: 'Holds one payment. The receiver, the hash and the deadline are written once. No function can change them.',
};

/** The text of a contract function, with its comment, without the outer indentation. */
function functionSource(name) {
  const [block] = LOCK_SOURCE.match(
    new RegExp(`(?: {4}///.*\\n)* {4}function ${name}\\([\\s\\S]*?\\n {4}\\}`),
  );
  return block.replace(/^ {4}/gm, '');
}

const KEYWORDS =
  /\b(function|external|payable|returns|require|emit|storage|return|bytes32|uint256|uint128|uint64|address)\b/g;
const highlight = (code) =>
  esc(code)
    .replace(/^(\/\/\/.*)$/gm, '<i>$1</i>')
    .replace(/^(?!<i>).*$/gm, (line) => line.replace(KEYWORDS, '<b>$1</b>'));

function setupTabs(container, names, select) {
  container.innerHTML = names.map((name) => `<button>${name}</button>`).join('');
  const open = (name) => {
    for (const button of container.children) button.setAttribute('aria-pressed', button.textContent === name);
    select(name);
  };
  for (const button of container.children) button.onclick = () => open(button.textContent);
  open(names[0]);
}

export function setupDevelopers() {
  $('ep').innerHTML = ENDPOINTS.map(
    ([method, path, purpose]) =>
      `<tr><td>${method}</td><td><code>${path}</code></td><td>${purpose}</td></tr>`,
  ).join('');

  const snippets = examples(location.origin);
  setupTabs($('tabs'), ['Quote', 'New account', 'Start and lock', 'Collect'], (name) => {
    $('snip').textContent = snippets[name];
    $('copy').onclick = () => copy(snippets[name], 'Copied.');
  });

  setupTabs($('os-tabs'), Object.keys(FUNCTIONS), (name) => {
    $('os-code').innerHTML = highlight(functionSource(name));
    $('os-say').textContent = FUNCTIONS[name];
  });
}
