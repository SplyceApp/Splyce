import { TESTNET_KEYS } from '../../shared/chains.js';
import { randomHex } from '../../shared/bytes.js';
import { createAccount, openSession } from '../auth.js';
import { one, run } from '../db.js';
import { contractsByChain, rpc, weiToMicro } from '../evm.js';
import { check, json, now } from '../http.js';
import { checksumAddress, isEvmAddress, isSolanaAddress, verifyWallet } from '../signature.js';

/**
 * Wallet sign-in. Signing a free message links a wallet to an account, and brings that account back on another
 * device. The message follows EIP-4361 so that wallets can show it properly and warn about a wrong domain.
 */
const CHALLENGE_SECONDS = 300;

const isoTime = (seconds) => new Date(seconds * 1000).toISOString();

function signInMessage({ kind, address, url, nonce, issued, expires }) {
  const network = kind === 'evm' ? 'Ethereum' : 'Solana';
  return [
    `${url.host} wants you to sign in with your ${network} account:`,
    address,
    '',
    'Sign in to Splyce. This is free and sends no transaction.',
    '',
    `URI: ${url.origin}`,
    'Version: 1',
    `Chain ID: ${kind === 'evm' ? 1 : 'mainnet'}`,
    `Nonce: ${nonce}`,
    `Issued At: ${isoTime(issued)}`,
    `Expiration Time: ${isoTime(expires)}`,
  ].join('\n');
}

export async function postChallenge({ db, url, input }) {
  const { kind } = input;
  check(kind === 'evm' || kind === 'solana', 'Unknown wallet type.');
  const valid = kind === 'evm' ? isEvmAddress(input.address) : isSolanaAddress(input.address);
  check(valid, 'This wallet address is not valid.');

  const address = kind === 'evm' ? checksumAddress(input.address) : input.address;
  const nonce = randomHex(12);
  const issued = now();
  const expires = issued + CHALLENGE_SECONDS;
  const message = signInMessage({ kind, address, url, nonce, issued, expires });

  await run(db, `DELETE FROM hw_challenges WHERE expires<?`, issued);
  await run(
    db,
    `INSERT INTO hw_challenges(nonce,kind,addr,message,expires) VALUES(?,?,?,?,?)`,
    nonce,
    kind,
    address,
    message,
    expires,
  );
  return json({ nonce, message });
}

export async function postVerify({ db, account, input }) {
  // deleting the challenge while reading it means a signature can be used once
  const challenge = await one(
    db,
    `DELETE FROM hw_challenges WHERE nonce=? RETURNING kind,addr,message,expires`,
    String(input.nonce),
  );
  check(challenge && challenge.expires >= now(), 'This request expired. Try again.', 410);
  const { kind, message } = challenge;
  const signed = await verifyWallet({
    kind,
    message,
    address: challenge.addr,
    signature: String(input.signature),
  });
  check(signed, 'The signature does not match this wallet.', 401);

  const address = kind === 'evm' ? challenge.addr.toLowerCase() : challenge.addr;
  const linked = await one(
    db,
    `SELECT w.acct,a.name FROM hw_wallets w JOIN hw_accounts a ON a.id=w.acct WHERE w.addr=?`,
    address,
  );
  if (linked && linked.acct !== account?.id) {
    return json({ token: await openSession(db, linked.acct), name: linked.name, restored: true });
  }

  const owner = account || (await createAccount(db));
  await run(
    db,
    `INSERT INTO hw_wallets(addr,kind,acct,at) VALUES(?,?,?,?) ON CONFLICT(addr) DO NOTHING`,
    address,
    kind,
    owner.id,
    now(),
  );
  return json({ token: owner.token || null, name: owner.name, restored: false });
}

/** Coins an address holds on every testnet that is open. A network that does not answer comes back as null. */
export async function getWalletBalances({ db, env, url }) {
  const address = url.searchParams.get('address') || '';
  check(isEvmAddress(address), 'This wallet address is not valid.');
  const contracts = await contractsByChain(db);
  const open = TESTNET_KEYS.filter((key) => contracts[key]);
  const balances = await Promise.all(
    open.map((key) =>
      rpc(env, key, 'eth_getBalance', [address, 'latest'])
        .then(weiToMicro)
        .catch(() => null),
    ),
  );
  return json({ balances: Object.fromEntries(open.map((key, i) => [key, balances[i]])) });
}
