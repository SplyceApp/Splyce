# Protocol

Splyce settles a circle of payments across chains with hash time-locked contracts (HTLCs). This page explains the rules,
why they hold, and where they stop holding.

## The ring

A ring has 2 to 4 people. Person `i` pays person `i + 1`, and the last one pays the first. Each payment (a _leg_) happens
on one chain, in its native coin. Every leg has the same dollar value at the moment of the match, so the amounts are
fixed before anyone locks and do not move with the market.

The first person is the _leader_. Their browser draws 32 random bytes, the secret, and sends only its SHA-256 hash. All
the locks of the ring use that hash.

## Locking, then collecting

1. The leader locks first. Each person locks only after seeing the lock before theirs confirmed.
2. Once every leg is locked, the leader collects the last one, the leg that pays them. The transaction contains the
   secret, so it becomes public.
3. Everyone else reads the secret and collects the leg that pays them.

The contract gives a lock two exits:

- `claim(id, secret)` before the deadline pays the receiver;
- `refund(id)` from the deadline on pays the sender.

Anyone can send either transaction. The destination was written when the coins were locked, so the sender of the
transaction cannot change who gets paid. The fee is 0.1%, taken from claims only. A refund returns the full amount.

## Deadlines

Deadlines decrease along the ring. With `n` people and a step of 30 minutes, leg `i` expires at

```
start + (2n - i) * step
```

For three people: 3 h, 2 h 30 and 2 h. The leader's own lock expires last, and the leg that pays the leader expires
first. That order matters:

- The leader must collect, and so reveal the secret, before the earliest deadline.
- Whoever pays the person who just revealed the secret has at least one full step left to use it on their own leg.

If the order were reversed, someone could reveal the secret at the last second, collect, and refund their own lock before
the next person had time to act.

People have `n` steps to lock. If a lock is missing after its turn, the server marks the swap as refunding, and the
interface asks everyone to take their coins back once their deadline passes. The contract does not need the server for
that: `refund` works from any wallet or block explorer.

## What the server can and cannot do

The Worker matches offers, stores the terms of a swap and reads the chains. It holds no key.

|                                             | Can the server do it?                                                                                            |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Take or redirect locked coins               | No. The contract has no such function                                                                            |
| Learn the secret before the leader collects | No. It only receives the hash. In practice mode the leader sends it to collect, since the server plays the chain |
| Propose bad terms                           | Yes, so the card shows the amounts and the wallet shows the transaction before anything is signed                |
| Stop working mid-swap                       | Yes. Locked coins can still be claimed or refunded directly on the contract                                      |

Before asking the next person to lock, the server checks the previous lock on its chain: same swap, hash, addresses,
amount and deadline, in a successful transaction. A person who does not want to rely on that check can read the `Locked`
event themselves.

## Known limits

- **The leader has an option.** Between the last lock and the first deadline, the leader can wait and collect only if the
  price moved their way. The others get a full refund, but their coins were idle. Short deadlines reduce this and cannot
  remove it. A bond is one possible answer, and is not implemented.
- **People must be present.** After the secret is public, each person has to collect before their deadline. Someone who
  goes offline for too long can lose their side: the lock that pays them returns to its sender, while the secret still
  opens the lock they made. Since anyone can send a claim, someone else can do it for them. This is the main risk of the
  design, and the reason watchers are planned.
- **Reorganisations.** On testnets one confirmation is enough for a lock to count. A deployment with real value would
  need a depth chosen per chain, and longer steps to match.
- **Network fees.** Every leg costs two transactions on its own chain, which makes very small swaps pointless on
  expensive networks.
- **No audit.** The contract is short and tested, which is not the same as reviewed.

## Practice mode

Practice mode follows the same states with a database in place of the contracts: balances leave the account when a leg is
locked, and are credited on claim or refund. Bots post offers and answer yours. They are named _Maker_ and marked as bots
in the book. If a person does not lock within the window, everyone is refunded, exactly as on a chain.
