import { CHAIN_KEYS, CHAINS, TESTNET_KEYS } from '../../shared/chains.js';
import { $, coinLabel, esc, table } from '../dom.js';
import { amount, dollars, shortAddress } from '../format.js';
import { emit, isPractice, networkName, practiceBalances, S, usdOf } from '../store.js';

/** Practice mode: your play balances. Testnet: the lock contracts, and what your wallet holds on each network. */

let drawn = '';

function drawPractice() {
  const balances = practiceBalances();
  const value = (key) => usdOf(balances[key] || 0, key);
  const total = CHAIN_KEYS.reduce((sum, key) => sum + value(key), 0);
  const sorted = [...CHAIN_KEYS].sort((a, b) => value(b) - value(a));

  $('bl-t').textContent = S.server.me ? `Practice balances of ${S.server.me.name}` : 'Practice balances';
  $('bl-s').textContent = dollars(Math.round(total));
  $('alo').hidden = !total;
  $('alo').innerHTML = sorted
    .filter((key) => balances[key] > 0)
    .map(
      (key, i) => `<i style="width:${(value(key) / total) * 100}%;--o:${Math.max(0.28, 1 - i * 0.16)}"></i>`,
    )
    .join('');
  return table(
    [['Asset'], ['Balance', 'r'], ['Value', 'r'], ['Share', 'r hide'], ['']],
    sorted.map((key) => {
      const share = total ? ((value(key) / total) * 100).toFixed(1) : 0;
      const swap = balances[key] > 0 ? `<button class="btn o s" data-g="${key}">Swap</button>` : '';
      return `<tr><td>${coinLabel(key, networkName(key))}</td><td class="r"><b>${amount(balances[key] || 0)}</b></td><td class="r mute">${dollars(value(key))}</td><td class="r hide mute">${share}%</td><td>${swap}</td></tr>`;
    }),
  );
}

function drawTestnet() {
  $('bl-t').textContent = 'Lock contracts';
  $('bl-s').textContent = '';
  $('alo').hidden = true;
  return table(
    [['Network'], ['Contract'], ['In your wallet', 'r'], ['Status', 'r']],
    TESTNET_KEYS.map((key) => {
      const address = S.server.contracts[key];
      const held = S.walletBalances[key];
      const link = address
        ? `<a href="${CHAINS[key].test.scan}/address/${esc(address)}" target="_blank" rel="noopener">${esc(shortAddress(address))}</a>`
        : '<span class="mute">None</span>';
      return `<tr><td>${coinLabel(key, networkName(key))}</td><td>${link}</td><td class="r">${held === undefined || held === null ? '<span class="mute">–</span>' : `<b>${amount(held)}</b>`}</td><td>${address ? 'Open' : 'Not deployed'}</td></tr>`;
    }),
  );
}

export function drawBalances() {
  const html = isPractice() ? drawPractice() : drawTestnet();
  if (html === drawn) return;
  $('bal').innerHTML = drawn = html;
  for (const button of $('bal').querySelectorAll('[data-g]')) {
    const give = button.dataset.g;
    button.onclick = () => emit('order', { give, want: give === S.want ? S.give : S.want, sameValue: true });
  }
}
