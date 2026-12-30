/** The /admin page: links shown on the site, and deployment of the lock contract from the owner's wallet. */

const UNKNOWN_CHAIN = 4902;
const $ = (id) => document.getElementById(id);
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let data;
let messageTimer;

function say(message) {
  $('msg').textContent = message;
  clearTimeout(messageTimer);
  messageTimer = setTimeout(() => ($('msg').textContent = ''), 6000);
}

async function api(path, body = {}) {
  const response = await fetch(`/api/admin/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-admin-key': $('key').value },
    body: JSON.stringify(body),
  });
  const answer = await response.json();
  if (!response.ok) throw new Error(answer.error);
  return answer;
}

async function load() {
  data = await api('load');
  $('login').hidden = true;
  $('site').hidden = false;
  $('contracts').hidden = false;
  for (const input of $('site').querySelectorAll('input')) input.value = data.site[input.name] || '';
  drawChains();
}

function drawChains() {
  const rows = Object.entries(data.chains).map(([key, chain]) => {
    const address = data.contracts[key];
    const row = document.createElement('div');
    const name = document.createElement('span');
    const status = document.createElement('small');
    const button = document.createElement('button');
    row.className = 'row';
    status.textContent = address || 'Not deployed';
    name.append(chain.name, status);
    button.textContent = address ? 'Deploy again' : 'Deploy';
    button.onclick = () => deploy(key, chain, button);
    row.append(name, button);
    return row;
  });
  $('chains').replaceChildren(...rows);
}

const ask = (method, params = []) => window.ethereum.request({ method, params });

async function switchNetwork({ id, name, rpc, scan, coin }) {
  const chainId = `0x${id.toString(16)}`;
  try {
    await ask('wallet_switchEthereumChain', [{ chainId }]);
  } catch (error) {
    if ((error.data?.originalError?.code ?? error.code) !== UNKNOWN_CHAIN) throw error;
    const nativeCurrency = { name: coin, symbol: coin, decimals: 18 };
    await ask('wallet_addEthereumChain', [
      { chainId, chainName: name, rpcUrls: [rpc], blockExplorerUrls: [scan], nativeCurrency },
    ]);
  }
}

async function waitForReceipt(tx) {
  for (let tries = 0; tries < 60; tries++) {
    await pause(2500);
    const receipt = await ask('eth_getTransactionReceipt', [tx]);
    if (receipt) return receipt;
  }
  return null;
}

/** The server reads the code from its own RPC, which can lag a few seconds behind the wallet. */
async function register(key, address, tx) {
  for (let tries = 0; ; tries++) {
    try {
      return await api('contract', { chain: key, addr: address, tx });
    } catch (error) {
      if (tries > 5) throw error;
      await pause(3000);
    }
  }
}

async function deploy(key, chain, button) {
  if (!window.ethereum) return say('No wallet found in this browser.');
  button.disabled = true;
  try {
    const [from] = await ask('eth_requestAccounts');
    await switchNetwork(chain);
    const tx = await ask('eth_sendTransaction', [{ from, data: data.code }]);
    say(`Sent. Waiting for ${chain.name}.`);
    const receipt = await waitForReceipt(tx);
    if (receipt?.status !== '0x1') {
      throw new Error('The deployment did not confirm. Check it in your wallet.');
    }
    await register(key, receipt.contractAddress, tx);
    say(`${chain.name} is ready.`);
    await load();
  } catch (error) {
    say(error.message || 'Something failed.');
  }
  button.disabled = false;
}

$('login').onsubmit = (event) => {
  event.preventDefault();
  load().catch((error) => say(error.message));
};
$('site').onsubmit = (event) => {
  event.preventDefault();
  api('site', Object.fromEntries(new FormData($('site'))))
    .then(() => say('Saved. The site shows it within a few seconds.'))
    .catch((error) => say(error.message));
};
