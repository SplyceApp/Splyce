import { CHAINS } from '../../shared/chains.js';
import { $, esc, icon } from '../dom.js';
import { amount } from '../format.js';
import { isPractice, networkName, practiceBalances, S } from '../store.js';

/** The dialog that lists coins, with what you hold of each. */
export function chooseChain(title, current, onPick, keys) {
  const balances = isPractice() ? practiceBalances() : S.walletBalances;
  $('pick-h').textContent = title;
  $('pick-g').innerHTML = keys
    .map((key) => {
      const held = isPractice() || balances[key] !== undefined ? amount(balances[key] || 0) : '';
      return `<button data-k="${key}" aria-pressed="${key === current}">${icon(key)}<span><b>${CHAINS[key].coin}</b><small>${esc(networkName(key))}</small></span><small>${held}</small></button>`;
    })
    .join('');
  for (const button of $('pick-g').children) {
    button.onclick = () => {
      $('pick').close();
      onPick(button.dataset.k);
    };
  }
  $('pick').showModal();
}
