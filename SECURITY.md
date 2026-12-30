# Security

Splyce is a prototype. The lock contract has not been audited and is meant for testnets only. Do not send it coins that
have value.

## Report a problem

Please do not open a public issue for something that could put coins or accounts at risk. Use **Security > Report a
vulnerability** on GitHub, which opens a private conversation with the maintainers. Say what you did, what happened and
what you expected. A failing test is the best report.

There is no bounty at the moment. You will be credited in the fix if you wish.

## What matters most

- any way to move locked coins other than to the receiver with the secret, or to the sender after the deadline;
- any way for one member of a swap to be paid while another can be neither paid nor refunded;
- acting on someone else's account, offer or swap;
- running a script on the site through data coming from a server, a wallet or a link.

The limits we already know about are listed in [docs/protocol.md](docs/protocol.md#known-limits).

## How accounts are protected

Accounts have no password and no email. The browser keeps a random token and the database keeps only its SHA-256. A wallet
can be linked by signing a message that names the site, expires after five minutes and works once. Sessions opened that
way last 30 days and can be ended at any time.
