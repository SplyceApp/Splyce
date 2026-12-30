// Splyce: one-file Cloudflare Worker (site, API and D1 database).
// This file is generated from the sources by `npm run build`. Do not edit it by hand.
//
// To run it from the Cloudflare dashboard:
//   1. Create a Worker, paste this file and deploy.
//   2. Settings > Bindings: add a D1 database named DB. Tables are created on the first visit.
//   3. Settings > Variables and secrets: add a secret named ADMIN_KEY, the password of /admin.
// Optional: your own RPC per testnet, in RPC_ETH, RPC_BASE, RPC_ARB, RPC_RH, RPC_BNB and RPC_AVAX.


// src/shared/chains.js
var CHAINS = {
  btc: { name: "Bitcoin", coin: "BTC", color: "#FF8A1F", icon: "bitcoin", secs: 600 },
  eth: {
    name: "Ethereum",
    coin: "ETH",
    color: "#7A8CFF",
    icon: "ethereum",
    secs: 24,
    test: {
      id: 11155111,
      name: "Ethereum Sepolia",
      rpc: "https://ethereum-sepolia-rpc.publicnode.com",
      scan: "https://sepolia.etherscan.io",
      conf: 1
    }
  },
  sol: { name: "Solana", coin: "SOL", color: "#A05CFF", icon: "solana", secs: 1 },
  base: {
    name: "Base",
    coin: "ETH",
    color: "#1F3DFF",
    icon: "base",
    secs: 2,
    test: {
      id: 84532,
      name: "Base Sepolia",
      rpc: "https://sepolia.base.org",
      scan: "https://sepolia.basescan.org",
      conf: 1
    }
  },
  arb: {
    name: "Arbitrum",
    coin: "ETH",
    color: "#1FA2FF",
    icon: "arbitrum-one",
    secs: 1,
    test: {
      id: 421614,
      name: "Arbitrum Sepolia",
      rpc: "https://sepolia-rollup.arbitrum.io/rpc",
      scan: "https://sepolia.arbiscan.io",
      conf: 1
    }
  },
  rh: {
    name: "Robinhood Chain",
    coin: "ETH",
    color: "#A8E000",
    icon: "robinhood",
    secs: 1,
    test: {
      id: 46630,
      name: "Robinhood Chain Testnet",
      rpc: "https://rpc.testnet.chain.robinhood.com",
      scan: "https://explorer.testnet.chain.robinhood.com",
      conf: 1
    }
  },
  bnb: {
    name: "BNB Chain",
    coin: "BNB",
    color: "#FFC21A",
    icon: "binance-smart-chain",
    secs: 2,
    test: {
      id: 97,
      name: "BNB Testnet",
      rpc: "https://bsc-testnet-rpc.publicnode.com",
      scan: "https://testnet.bscscan.com",
      conf: 1
    }
  },
  avax: {
    name: "Avalanche",
    coin: "AVAX",
    color: "#FF3D4E",
    icon: "avalanche",
    secs: 2,
    test: {
      id: 43113,
      name: "Avalanche Fuji",
      rpc: "https://api.avax-test.network/ext/bc/C/rpc",
      scan: "https://testnet.snowtrace.io",
      conf: 1
    }
  },
  sui: { name: "Sui", coin: "SUI", color: "#63C2FF", icon: "sui", secs: 1 }
};
var CHAIN_KEYS = Object.keys(CHAINS);
var TESTNET_KEYS = CHAIN_KEYS.filter((key) => CHAINS[key].test);
var START_BALANCES = { btc: 0.12, eth: 2.5, sol: 60, base: 1, bnb: 4 };
var FEE_DIVISOR = 1e3;
var MICRO = 1e6;
var STEP_SECONDS = true ? 1800 : 1800;
var afterFee = (micro) => micro - Math.floor(micro / FEE_DIVISOR);

// contracts/SplyceLock.sol
var SplyceLock_default = '// SPDX-License-Identifier: MIT\npragma solidity 0.8.28;\n\n/// Splyce lock: holds one leg of a swap ring in the chain\'s native coin.\n/// The coins can only go two ways: to `to` with the secret before the deadline,\n/// or back to `from` after it. Nobody, including the deployer, can redirect them.\ncontract SplyceLock {\n    struct Lock {\n        address from;\n        uint64 deadline;\n        uint8 state; // 0 none, 1 locked, 2 claimed, 3 refunded\n        address to;\n        uint128 amount;\n        bytes32 hash;\n    }\n\n    uint256 public constant FEE_DIVISOR = 1000; // 0.1%, taken only when a leg is claimed\n    uint256 public constant MAX_TIME = 2 days;\n    address public feeTo;\n    uint256 public fees;\n    mapping(bytes32 => Lock) public locks;\n\n    event Locked(bytes32 indexed id, bytes32 indexed ring, bytes32 indexed hash, address from, address to, uint256 amount, uint256 deadline);\n    event Claimed(bytes32 indexed id, bytes32 secret);\n    event Refunded(bytes32 indexed id);\n\n    constructor() { feeTo = msg.sender; }\n\n    function lock(bytes32 ring, bytes32 hash, address to, uint64 deadline) external payable returns (bytes32 id) {\n        require(msg.value > 0 && msg.value <= type(uint128).max, "amount");\n        require(to != address(0), "to");\n        require(deadline > block.timestamp && deadline <= block.timestamp + MAX_TIME, "deadline");\n        id = keccak256(abi.encode(ring, hash, msg.sender, to, msg.value, deadline));\n        require(locks[id].state == 0, "exists");\n        locks[id] = Lock(msg.sender, deadline, 1, to, uint128(msg.value), hash);\n        emit Locked(id, ring, hash, msg.sender, to, msg.value, deadline);\n    }\n\n    /// Anyone may submit the secret; the coins always go to `to`.\n    function claim(bytes32 id, bytes32 secret) external {\n        Lock storage l = locks[id];\n        require(l.state == 1, "state");\n        require(block.timestamp < l.deadline, "late");\n        require(sha256(abi.encodePacked(secret)) == l.hash, "secret");\n        l.state = 2;\n        uint256 fee = l.amount / FEE_DIVISOR;\n        fees += fee;\n        emit Claimed(id, secret);\n        _send(l.to, l.amount - fee);\n    }\n\n    /// Anyone may trigger it after the deadline; the coins always return to `from`.\n    function refund(bytes32 id) external {\n        Lock storage l = locks[id];\n        require(l.state == 1, "state");\n        require(block.timestamp >= l.deadline, "early");\n        l.state = 3;\n        emit Refunded(id);\n        _send(l.from, l.amount);\n    }\n\n    function collect() external {\n        uint256 f = fees;\n        fees = 0;\n        _send(feeTo, f);\n    }\n\n    function _send(address a, uint256 v) private {\n        (bool ok, ) = a.call{value: v}("");\n        require(ok, "send");\n    }\n}\n';

// src/assets/logo.svg
var logo_default = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="13" fill="#060607"/><g transform="translate(32 32) scale(.62) translate(-32 -32)"><path fill="#fff" d="M55 8V19H23.75a3.75 3.75 0 0 0 0 7.500H33.800L26.800 37.500H23.750A14.750 14.750 0 0 1 23.750 8ZM9 56V45H40.250a3.750 3.750 0 0 0 0-7.500H30.200L37.200 26.500H40.250A14.750 14.750 0 0 1 40.250 56Z"/></g></svg>';

// src/assets/mark-dark.svg
var mark_dark_default = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path fill="#fff" d="M55 8V19H23.75a3.75 3.75 0 0 0 0 7.500H33.800L26.800 37.500H23.750A14.750 14.750 0 0 1 23.750 8ZM9 56V45H40.250a3.750 3.750 0 0 0 0-7.500H30.200L37.200 26.500H40.250A14.750 14.750 0 0 1 40.250 56Z"/></svg>';

// src/assets/mark.svg
var mark_default = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><path fill="#060607" d="M55 8V19H23.75a3.75 3.75 0 0 0 0 7.500H33.800L26.800 37.500H23.750A14.750 14.750 0 0 1 23.750 8ZM9 56V45H40.250a3.750 3.750 0 0 0 0-7.500H30.200L37.200 26.500H40.250A14.750 14.750 0 0 1 40.250 56Z"/></svg>';

// page:page:admin
var page_admin_default = { html: '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8" />\n<meta name="viewport" content="width=device-width,initial-scale=1" />\n<meta name="robots" content="noindex" />\n<title>Splyce admin</title>\n<link rel="icon" href="/logo.svg" type="image/svg+xml" />\n<style>@font-face{font-family:Funnel;src:url(https://cdn.jsdelivr.net/npm/@fontsource-variable/funnel-display@6.0.0/files/funnel-display-latin-wght-normal.woff2) format("woff2");font-weight:300 800;font-display:swap}@font-face{font-family:Geist;src:url(https://cdn.jsdelivr.net/npm/@fontsource-variable/geist@6.0.1/files/geist-latin-wght-normal.woff2) format("woff2");font-weight:100 900;font-display:swap}*{box-sizing:border-box}body{margin:0;background:#060607;color:#f3f4f6;font:400 15px/1.5 Geist,system-ui,sans-serif;-webkit-font-smoothing:antialiased;color-scheme:dark}main{width:min(720px,100% - 32px);margin:44px auto;display:grid;gap:18px}h1{display:flex;align-items:center;gap:11px;font-size:26px}h1 img{width:26px}h1,h2{font-family:Funnel,sans-serif;font-weight:520;margin:0;letter-spacing:-.03em}h2{font-size:20px}section,form{background:#0e0f12;border:1px solid #ffffff1f;border-radius:6px;padding:22px;display:grid;gap:14px}label{display:grid;gap:5px;font-weight:500;font-size:14px}input{height:42px;border:1px solid #ffffff33;border-radius:4px;padding:0 12px;font:inherit;width:100%;background:#060607;color:inherit}input:focus-visible,button:focus-visible{outline:2px solid #85a4ff;outline-offset:1px}button{min-height:42px;border:0;border-radius:4px;background:#f3f4f6;color:#060607;padding:0 18px;font:inherit;font-weight:560;cursor:pointer;justify-self:start}button:disabled{opacity:.5}.row{display:flex;gap:12px;align-items:center;justify-content:space-between;border-top:1px solid #ffffff1f;padding-top:12px;flex-wrap:wrap}.row span{font-weight:560}small{display:block;color:#9296a1;overflow-wrap:anywhere;font-weight:400}p{margin:0;color:#9296a1}#msg{position:fixed;bottom:20px;left:50%;transform:translate(-50%);background:#fff;color:#060607;border-radius:4px;padding:12px 18px;max-width:92vw}#msg:empty{display:none}[hidden]{display:none!important}#chains{display:grid;gap:12px}</style>\n</head>\n<body>\n<main>\n<h1><img src="/mark-dark.svg" alt="" />Splyce admin</h1>\n<form id="login">\n<label>Admin key<input id="key" type="password" autocomplete="current-password" /></label>\n<button>Open</button>\n<p>This is the ADMIN_KEY secret from your Worker settings.</p>\n</form>\n<form id="site" hidden>\n<h2>Links and token</h2>\n<label\n>GitHub repository<input name="github" placeholder="https://github.com/you/splyce" /><small\n>Once set, the site says that the whole project is open source and links to it.</small\n></label\n>\n<label>X link<input name="x" placeholder="https://x.com/" /></label>\n<label>Telegram link<input name="tg" placeholder="https://t.me/" /></label>\n<label>Token contract address<input name="ca" placeholder="Leave empty before launch" /></label>\n<label>Chain of the token<input name="token_chain" placeholder="Solana" /></label>\n<label>Buy link<input name="buy" placeholder="https://" /></label>\n<button>Save</button>\n</form>\n<section id="contracts" hidden>\n<h2>Testnet lock contracts</h2>\n<p>\nEach button deploys the lock from your wallet with test coins. Testnet opens on the site once two chains are ready. The wallet\nthat deploys receives the 0.1% fee.\n</p>\n<div id="chains"></div>\n</section>\n</main>\n<div id="msg" role="status"></div>\n<script>(()=>{var r=t=>document.getElementById(t),h=t=>new Promise(e=>setTimeout(e,t)),l,w;function s(t){r("msg").textContent=t,clearTimeout(w),w=setTimeout(()=>r("msg").textContent="",6e3)}async function m(t,e={}){let n=await fetch(`/api/admin/${t}`,{method:"POST",headers:{"content-type":"application/json","x-admin-key":r("key").value},body:JSON.stringify(e)}),a=await n.json();if(!n.ok)throw new Error(a.error);return a}async function f(){l=await m("load"),r("login").hidden=!0,r("site").hidden=!1,r("contracts").hidden=!1;for(let t of r("site").querySelectorAll("input"))t.value=l.site[t.name]||"";p()}function p(){let t=Object.entries(l.chains).map(([e,n])=>{let a=l.contracts[e],o=document.createElement("div"),i=document.createElement("span"),c=document.createElement("small"),d=document.createElement("button");return o.className="row",c.textContent=a||"Not deployed",i.append(n.name,c),d.textContent=a?"Deploy again":"Deploy",d.onclick=()=>C(e,n,d),o.append(i,d),o});r("chains").replaceChildren(...t)}var u=(t,e=[])=>window.ethereum.request({method:t,params:e});async function y({id:t,name:e,rpc:n,scan:a,coin:o}){let i=`0x${t.toString(16)}`;try{await u("wallet_switchEthereumChain",[{chainId:i}])}catch(c){if((c.data?.originalError?.code??c.code)!==4902)throw c;await u("wallet_addEthereumChain",[{chainId:i,chainName:e,rpcUrls:[n],blockExplorerUrls:[a],nativeCurrency:{name:o,symbol:o,decimals:18}}])}}async function g(t){for(let e=0;e<60;e++){await h(2500);let n=await u("eth_getTransactionReceipt",[t]);if(n)return n}return null}async function N(t,e,n){for(let a=0;;a++)try{return await m("contract",{chain:t,addr:e,tx:n})}catch(o){if(a>5)throw o;await h(3e3)}}async function C(t,e,n){if(!window.ethereum)return s("No wallet found in this browser.");n.disabled=!0;try{let[a]=await u("eth_requestAccounts");await y(e);let o=await u("eth_sendTransaction",[{from:a,data:l.code}]);s(`Sent. Waiting for ${e.name}.`);let i=await g(o);if(i?.status!=="0x1")throw new Error("The deployment did not confirm. Check it in your wallet.");await N(t,i.contractAddress,o),s(`${e.name} is ready.`),await f()}catch(a){s(a.message||"Something failed.")}n.disabled=!1}r("login").onsubmit=t=>{t.preventDefault(),f().catch(e=>s(e.message))};r("site").onsubmit=t=>{t.preventDefault(),m("site",Object.fromEntries(new FormData(r("site")))).then(()=>s("Saved. The site shows it within a few seconds.")).catch(e=>s(e.message))};})();<\/script>\n</body>\n</html>\n', csp: "default-src 'none'; script-src 'sha256-nYw+BQztZU3R+w2GNK3QbbuS6tSxz6NRYKEZXq8QKg4=' https://static.cloudflareinsights.com; style-src 'unsafe-inline'; img-src 'self' data:; font-src https://cdn.jsdelivr.net; connect-src 'self' https://cloudflareinsights.com; base-uri 'none'; form-action 'self'; frame-ancestors 'none'" };

// page:page:client
var page_client_default = { html: '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8" />\n<meta name="viewport" content="width=device-width,initial-scale=1" />\n<title>Splyce: people are the bridge</title>\n<meta\nname="description"\ncontent="Swap native coins directly with other people, across nine blockchains. The payments are linked: everyone gets paid, or everyone gets refunded."\n/>\n<meta property="og:title" content="Splyce. People are the bridge." />\n<meta\nproperty="og:description"\ncontent="Swap native coins with other people, across blockchains. Everyone gets paid, or everyone gets refunded."\n/>\n<meta name="theme-color" content="#060607" />\n<link rel="icon" href="/logo.svg" type="image/svg+xml" />\n<link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin />\n<script>(()=>{try{(location.pathname!=="/"||location.hash||sessionStorage.getItem("splyce.intro")||matchMedia("(prefers-reduced-motion: reduce)").matches)&&document.documentElement.classList.add("ready")}catch{document.documentElement.classList.add("ready")}})();<\/script>\n<style>@font-face{font-family:Funnel;src:url(https://cdn.jsdelivr.net/npm/@fontsource-variable/funnel-display@6.0.0/files/funnel-display-latin-wght-normal.woff2) format("woff2");font-weight:300 800;font-display:swap}@font-face{font-family:Geist;src:url(https://cdn.jsdelivr.net/npm/@fontsource-variable/geist@6.0.1/files/geist-latin-wght-normal.woff2) format("woff2");font-weight:100 900;font-display:swap}:root,.dk{color-scheme:dark;--bg: #060607;--pan: #0e0f12;--pan2: #16181d;--fg: #f3f4f6;--mute: #9296a1;--line: #ffffff1f;--dash: #ffffff2e;--hot: #85a4ff;--ok: #85a4ff;--acc: #2b63ff}.lt{color-scheme:light;--bg: #e6e7ea;--pan: #ffffff;--pan2: #f0f1f3;--fg: #060607;--mute: #555a66;--line: #0606071f;--dash: #06060738;--hot: #1d4fe0;--ok: #1d4fe0;--acc: #2b63ff}.bl{color-scheme:dark;--bg: #1f56ff;--pan: #1747e0;--pan2: #ffffff1f;--fg: #fff;--mute: #dce5ff;--line: #ffffff4d;--dash: #ffffff66;--hot: #fff;--ok: #fff}.dk,.lt,.bl{background-color:var(--bg);color:var(--fg)}*{box-sizing:border-box;min-width:0}html{scroll-behavior:smooth;scroll-padding-top:64px;background:#060607}body{margin:0;background:var(--bg);color:var(--fg);font:400 16px/1.5 Geist,system-ui,sans-serif;-webkit-font-smoothing:antialiased;overflow-x:clip;transition:background-color .35s}#gl{position:fixed;inset:0;width:100%;height:100%;z-index:0;pointer-events:none}h1,h2,.dis{font-family:Funnel,Geist,sans-serif;font-weight:480;letter-spacing:-.042em;line-height:.98;margin:0;text-wrap:balance}h1{font-size:clamp(52px,6.7vw,116px);letter-spacing:-.052em;line-height:.93}h2{font-size:clamp(38px,4.6vw,76px)}h3{font:560 18px/1.3 Geist,sans-serif;letter-spacing:-.012em;margin:0}p{margin:0;text-wrap:pretty}a{color:inherit;text-underline-offset:3px}.lead{font-size:clamp(17px,1.3vw,20px);line-height:1.5;color:var(--mute);max-width:44ch}.mute{color:var(--mute)}button,input{font:inherit;color:inherit;letter-spacing:inherit}button{cursor:pointer}:focus-visible{outline:2px solid var(--hot);outline-offset:2px}.num,table,output,input,.dis{font-variant-numeric:tabular-nums}code,pre{font-family:Geist Mono,ui-monospace,Menlo,Consolas,monospace}.btn{display:inline-flex;align-items:center;justify-content:center;gap:9px;min-height:46px;padding:0 20px;border:1px solid transparent;border-radius:4px;background:var(--fg);color:var(--bg);font-weight:560;font-size:15px;text-decoration:none;white-space:nowrap;transition:background .15s,color .15s}.btn:hover{background:color-mix(in srgb,var(--fg) 84%,var(--bg))}.btn[disabled]{background:var(--pan2);color:var(--mute);cursor:default}.btn.o{background:transparent;color:var(--fg);border-color:var(--line)}.btn.o:hover{background:var(--pan2)}.btn.s{min-height:34px;padding:0 12px;font-size:14px}.lk{border:0;background:none;padding:0;color:var(--mute);font-size:14px;font-weight:500}.lk:hover{color:var(--fg)}.mi{display:block;flex:none;width:20px;height:20px;border-radius:28%}table{width:100%;border-collapse:collapse;font-size:15px}th{text-align:left;font-weight:450;font-size:13.5px;color:var(--mute);padding:10px 16px 10px 0;border-bottom:1px solid var(--line)}td{padding:0 16px 0 0;height:50px;border-bottom:1px solid var(--line)}td:last-child,th:last-child{padding-right:0;text-align:right}td .a{display:flex;align-items:center;gap:11px}td b{font-weight:560}td small{font-size:13.5px;color:var(--mute)}.r,th.r{text-align:right}.path{display:inline-flex;align-items:center;gap:7px}.path i{width:10px;height:1px;background:var(--mute)}.path .mi{width:18px;height:18px}[hidden],body[data-view=home] .v-app,body[data-view=app] .v-home{display:none!important}.w{width:min(1360px,100% - 64px);margin-inline:auto;position:relative;z-index:1}.win{border:1px solid var(--line);border-radius:6px;background:var(--pan)}.wh{display:flex;justify-content:space-between;align-items:center;gap:14px;min-height:48px;padding:0 18px;border-bottom:1px solid var(--line);font-size:14px;color:var(--mute)}.wh b{color:var(--fg);font-weight:560;font-size:15px}@media(max-width:640px){.w{width:calc(100% - 36px)}td,th{padding-right:10px}}@media(prefers-reduced-motion:reduce){*,*:before,*:after{animation:none!important;transition:none!important}html{scroll-behavior:auto}}#head{position:fixed;inset:0 0 auto;z-index:20;transition:background .2s}#head .w{display:flex;align-items:center;gap:30px;height:64px}#head.on{background:var(--bg);border-bottom:1px solid var(--line)}.brand{display:flex;align-items:center;gap:10px;text-decoration:none;font:560 22px/1 Funnel,sans-serif;letter-spacing:-.04em}.brand svg{width:24px;height:24px;fill:currentColor}#head nav{display:flex;gap:26px;margin-left:auto}#head nav a{text-decoration:none;font-size:15px;color:var(--mute);padding-block:12px}#head nav a:hover{color:var(--fg)}#head .btn{min-height:38px;font-size:14.5px;padding:0 16px}@media(max-width:900px){#head nav{display:none}#head .btn{margin-left:auto}}.sec{border-top:1px solid var(--line)}.sec>.w:before,.hero>.w:before{content:"";position:absolute;inset:0;z-index:-1;pointer-events:none;--d: repeating-linear-gradient(180deg, var(--dash) 0 3px, transparent 3px 9px);background:var(--d) 25% 0/1px 100%,var(--d) 50% 0/1px 100%,var(--d) 75% 0/1px 100%;background-repeat:no-repeat}.pad{padding-block:clamp(72px,8vw,128px)}.hero{position:relative}.hero>.w{min-height:max(720px,100svh);display:grid;grid-template-rows:1fr auto;padding:64px 0 28px}.hero .t{align-self:center;padding:36px 0;max-width:min(760px,60%)}.hero .lead{margin:26px 0 32px}.cta{display:flex;flex-wrap:wrap;gap:10px}.ask{display:grid;grid-template-columns:1.15fr 44px 1.15fr 1.1fr auto;align-items:stretch;background:var(--pan)}.ask>*{padding:15px 20px 16px;border-left:1px solid var(--line)}.ask>:first-child{border-left:0}.ask label,.ask .l{display:block;font-size:13.5px;color:var(--mute)}.ask .v{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:5px}.ask input,.ask output{flex:1;width:100%;border:0;background:none;padding:0;outline:0;font:480 32px/1.15 Funnel,sans-serif;letter-spacing:-.04em}.ask .sw{padding:0;border-width:0 0 0 1px;background:none;border-color:var(--line);border-style:solid;display:grid;place-items:center}.ask .sw:hover{background:var(--pan2)}.ask .how{font-size:15px}.ask .how b{display:block;font-weight:560;margin-top:8px}.ask .go{padding:14px;display:grid}.ask .go .btn{height:100%;min-height:56px;padding:0 28px}.pick{flex:none;display:inline-flex;align-items:center;gap:9px;height:38px;padding:0 11px;border:1px solid var(--line);border-radius:4px;background:var(--pan2);font-weight:560;font-size:14.5px;white-space:nowrap}.pick:hover{border-color:var(--mute)}.pick span{font-weight:400;color:var(--mute)}.stat{display:grid;grid-template-columns:repeat(4,1fr);margin:0;grid-column:1/-1;padding:0!important;border-left:0!important;border-top:1px solid var(--line)}.stat div{padding:12px 20px 13px;border-left:1px solid var(--line);display:flex;justify-content:space-between;gap:12px;font-size:14.5px}.stat div:first-child{border-left:0}.stat dt{color:var(--mute)}.stat dd{margin:0;font-weight:560;font-variant-numeric:tabular-nums}@media(max-width:1080px){.stat{grid-template-columns:1fr 1fr}.stat div:nth-child(3){border-left:0}.stat div:nth-child(n+3){border-top:1px solid var(--line)}.hero .t{max-width:100%}.ask{grid-template-columns:1fr 1fr}.ask .sw{display:none}.ask>:nth-child(3){border-left:1px solid var(--line)}.ask .how,.ask .go{border-top:1px solid var(--line)}.ask .how{border-left:0}}@media(max-width:640px){.hero>.w{padding-bottom:18px}.hero .t{padding:326px 0 26px}.ask{grid-template-columns:1fr}.ask>*{border-left:0!important;border-top:1px solid var(--line)}.ask>:first-child{border-top:0}.stat{grid-template-columns:1fr}.stat div{border-left:0;padding-block:9px}.stat div+div{border-top:1px solid var(--line)}}.how-s{height:460vh}.how-s>.w{height:100%}.pin{position:sticky;top:64px;height:calc(100svh - 64px);min-height:620px;display:grid;grid-template-columns:minmax(0,.86fr) minmax(0,1.14fr);align-items:center}.stp{list-style:none;margin:34px 0 0;padding:0;border-top:1px solid var(--line)}.stp li{border-bottom:1px solid var(--line);position:relative}.stp li:after{content:"";position:absolute;left:0;bottom:-1px;height:1px;width:calc(var(--p, 0) * 100%);background:var(--fg)}.stp button{display:grid;grid-template-columns:34px 1fr;width:100%;border:0;background:none;text-align:left;padding:15px 0;color:var(--mute)}.stp i{font-style:normal;font-variant-numeric:tabular-nums}.stp b{font-weight:560;font-size:18px;letter-spacing:-.015em}.stp p{display:grid;grid-template-rows:0fr;transition:grid-template-rows .3s;grid-column:2}.stp p span{overflow:hidden}.stp [aria-current=step]{color:var(--fg)}.stp [aria-current=step] p{grid-template-rows:1fr;color:var(--mute)}.stp [aria-current=step] p span{padding-top:5px}.view{position:relative;height:100%;min-height:300px;overflow:hidden}.view .ln{position:absolute;inset:0;width:100%;height:100%;fill:none;stroke:var(--mute);stroke-width:1}.view .ln circle{fill:var(--bg);stroke:var(--fg)}.tag{position:absolute;left:0;top:0;display:grid;grid-template-columns:auto auto;gap:1px 9px;align-items:center;justify-content:start;font-size:13.5px;line-height:1.35;white-space:nowrap;color:var(--mute);background:var(--pan);border:1px solid var(--line);border-radius:4px;padding:8px 12px 8px 10px;will-change:transform}.tag b{font-weight:560;font-size:15px;color:var(--fg);font-variant-numeric:tabular-nums}.tag span{grid-column:2}.tag.locked span{color:var(--fg)}.tag.claimed span{color:var(--ok)}.cap{position:absolute;left:18px;bottom:16px;right:18px;display:flex;justify-content:space-between;align-items:end;gap:20px}.cap .dis{font-size:clamp(30px,3vw,46px)}.cap p{color:var(--mute);font-size:15px}@media(max-width:900px){.pin{grid-template-columns:minmax(0,1fr);grid-template-rows:minmax(0,1fr) auto;padding-bottom:14px}.pin .view{order:-1;min-height:0}.stp{margin-top:14px}.stp button{padding:10px 0}.pin h2{font-size:34px}.cap .dis{font-size:26px}}.two{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:end}.two .lead{margin:0}.two>:last-child{padding-left:22px}.duo{display:grid;grid-template-columns:1fr 1fr;margin-top:clamp(40px,5vw,76px);border:1px solid var(--line);border-radius:6px}.duo>div+div{border-left:1px solid var(--line)}.duo .pic{height:clamp(260px,30vw,430px)}.duo h3{padding:18px 24px 0;font-size:20px}.duo dl{margin:14px 24px 22px}.duo dl div{display:grid;grid-template-columns:150px 1fr;gap:16px;padding:12px 0;border-top:1px solid var(--line)}.duo dt{color:var(--mute)}.duo dd{margin:0;font-weight:500}@media(max-width:900px){.two,.duo{grid-template-columns:minmax(0,1fr)}.two{gap:20px}.two>:last-child{padding-left:0}.duo>div+div{border-left:0;border-top:1px solid var(--line)}.duo dl div{grid-template-columns:112px 1fr}}.nt{margin-top:clamp(36px,4vw,60px)}.nt table{background:var(--bg)}.nt td{height:58px}.nt td:first-child,.nt th:first-child{padding-left:18px}.nt td:last-child,.nt th:last-child{padding-right:18px}.nt td:nth-child(2){width:46%;padding-right:34px}.lane{position:relative;height:10px;--u: calc(100%/60);background:repeating-linear-gradient(90deg,var(--fg) 0 calc(var(--u) * .58),transparent calc(var(--u) * .58) calc(var(--u) * var(--s))),repeating-linear-gradient(90deg,var(--line) 0 calc(var(--u) * .58),transparent calc(var(--u) * .58) var(--u))}.lane:after{content:"";position:absolute;top:-9px;bottom:-9px;left:calc(var(--now) * 100%);width:1px;background:var(--acc);box-shadow:0 0 0 1px var(--acc)}.nt tr:hover td{background:var(--pan)}@media(max-width:900px){.nt .h{display:none}.nt td:nth-child(2){padding-right:12px}}.clk{margin-top:clamp(36px,4vw,60px);display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr)}.clk>div{padding:22px 24px}.clk>div+div{border-left:1px solid var(--line)}.clk .big{font:480 clamp(46px,5vw,76px)/1 Funnel,sans-serif;letter-spacing:-.05em}.rw{display:grid;grid-template-columns:70px 1fr 104px;gap:16px;align-items:center;height:44px;border-top:1px solid var(--line);font-size:15px}.rw i{display:block;height:12px;--u: calc(100%/42);background:repeating-linear-gradient(90deg,var(--c, var(--fg)) 0 calc(var(--u) * .64),transparent calc(var(--u) * .64) var(--u)) 0 0 / calc(var(--n) * 100%) 100% no-repeat}.rw .bar{position:relative;height:12px;--u: calc(100%/42)}.rw .bar:before,.rw .bar:after{content:"";position:absolute;inset:0;background:repeating-linear-gradient(90deg,var(--line) 0 calc(100% / 42 * .64),transparent calc(100% / 42 * .64) calc(100% / 42));clip-path:inset(0 calc((1 - var(--e)) * 100%) 0 0)}.rw .bar:after{background:repeating-linear-gradient(90deg,var(--fg) 0 calc(100% / 42 * .64),transparent calc(100% / 42 * .64) calc(100% / 42));clip-path:inset(0 calc((1 - var(--n)) * 100%) 0 0)}.rw span:last-child{text-align:right;font-weight:500}.rw.x .bar:after{background:repeating-linear-gradient(90deg,var(--acc) 0 calc(100% / 42 * .64),transparent calc(100% / 42 * .64) calc(100% / 42))}.rw.x span:last-child{color:var(--hot)}.rg{-webkit-appearance:none;appearance:none;width:calc(100% - 206px);margin:10px 0 0 86px;height:26px;background:linear-gradient(var(--line),var(--line)) 0 50%/100% 1px no-repeat;cursor:grab}.rg::-webkit-slider-thumb{-webkit-appearance:none;width:14px;height:26px;border-radius:2px;background:var(--fg);border:0}.rg::-moz-range-thumb{width:14px;height:26px;border-radius:2px;background:var(--fg);border:0}.know{display:grid;grid-template-columns:repeat(4,1fr);margin:0;border-top:0}.know div{padding:22px 24px 26px;border-left:1px solid var(--line)}.know div:first-child{border-left:0}.know dt{font-weight:560;letter-spacing:-.01em}.know dd{margin:7px 0 0;color:var(--mute);font-size:15px}@media(max-width:900px){.clk{grid-template-columns:1fr}.clk>div+div{border-left:0;border-top:1px solid var(--line)}.know{grid-template-columns:1fr 1fr}.know div:nth-child(3){border-left:0}.know div:nth-child(n+3){border-top:1px solid var(--line)}}@media(max-width:560px){.know{grid-template-columns:1fr}.know div{border-left:0}.know div+div{border-top:1px solid var(--line)}.rw{grid-template-columns:58px 1fr 84px;gap:10px}.rg{width:calc(100% - 162px);margin-left:68px}}.rc{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-items:center}.rcpt{background:#fff;color:#060607;border-radius:6px;font-size:14.5px;--mute: #555a66;--line: #0606071f;--fg: #060607;--ok: #1d4fe0;overflow:hidden}.rcpt .mi{width:16px;height:16px}.rcpt .t{display:flex;align-items:center;gap:10px;padding:18px 24px;font-weight:560;font-size:16px;border-bottom:1px solid var(--line)}.rcpt .t svg{width:22px;height:22px}.rcpt .t span{margin-left:auto;color:var(--ok);font-size:14.5px}.rcpt .b{padding:4px 24px 22px}.rcpt dl{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;margin:16px 0 8px}.rcpt dt{color:var(--mute);font-size:13.5px}.rcpt dd{margin:1px 0 0;font-weight:560;font-variant-numeric:tabular-nums}.rcpt td{height:42px}.rcpt .hx{display:grid;grid-template-columns:148px 1fr;gap:22px;margin-top:20px;align-items:start}.rcpt .hx svg{width:148px;height:148px;display:block}.rcpt code{font-size:12.5px;line-height:1.5;overflow-wrap:anywhere;display:block}.rcpt .hx span{color:var(--mute);font-size:13.5px}.rcpt .hx div+div{margin-top:10px}@media(max-width:900px){.rc{grid-template-columns:1fr;gap:36px}}@media(max-width:520px){.rcpt .h{display:none}.rcpt .hx{grid-template-columns:1fr}.rcpt .b,.rcpt .t{padding-inline:18px}}.dev{display:grid;grid-template-columns:minmax(0,.9fr) minmax(0,1.1fr);margin-top:clamp(36px,4vw,60px)}.dev>div+div{border-left:1px solid var(--line)}.ep td{height:46px}.ep td:first-child,.ep th:first-child{padding-left:18px;width:78px;color:var(--mute);font-size:13.5px}.ep td:last-child,.ep th:last-child{padding-right:18px;color:var(--mute)}.ep tr:last-child td{border:0}.ep code{font-size:14px}.tabs{display:flex;border-bottom:1px solid var(--line);overflow-x:auto}.tabs button{flex:none;border:0;border-right:1px solid var(--line);background:none;color:var(--mute);min-height:47px;padding:0 18px;font-weight:500;font-size:14.5px}.tabs [aria-pressed=true]{color:var(--fg);background:var(--pan2)}.dev pre{margin:0;padding:22px 20px;overflow-x:auto;font-size:13.5px;line-height:1.75;min-height:270px}@media(max-width:900px){.dev{grid-template-columns:1fr}.dev>div+div{border-left:0;border-top:1px solid var(--line)}}@media(max-width:560px){.ep td:nth-child(3),.ep th:nth-child(3){display:none}}.fin{height:clamp(300px,42vw,640px)}footer .f{display:flex;flex-wrap:wrap;gap:12px 28px;align-items:center;padding:26px 0 18px;font-size:15px}footer .f a:not(.brand):not(.btn){text-decoration:none;color:var(--mute)}footer .f a:hover{color:var(--fg)}footer .f .brand{margin-right:auto}footer .g{display:flex;flex-wrap:wrap;justify-content:space-between;gap:6px 28px;padding:16px 0 28px;border-top:1px solid var(--line);font-size:14px;color:var(--mute)}#links{display:flex;gap:20px}.avail{background:var(--bg)}.avh{display:flex;justify-content:space-between;align-items:baseline;gap:20px;padding:26px 0 18px}.avh h3{font-size:20px}.avh p{color:var(--mute);font-size:15px}.chs{display:grid;grid-template-columns:repeat(9,1fr);border:1px solid var(--line);border-radius:6px;background:var(--pan);margin-bottom:40px;overflow:hidden}.chs button{display:grid;gap:2px;justify-items:start;padding:18px 16px 16px;border:0;border-left:1px solid var(--line);background:none;text-align:left;transition:background .2s}.chs button:first-child{border-left:0}.chs button:hover{background:var(--pan2)}.chs .mi{width:44px;height:44px;margin-bottom:14px;transition:transform .35s cubic-bezier(.16,1,.3,1)}.chs button:hover .mi{transform:translateY(-4px)}.chs b{font-weight:560;font-size:15px;white-space:nowrap}.chs small{font-size:13.5px;color:var(--mute);white-space:nowrap;font-variant-numeric:tabular-nums}@media(max-width:1180px){.chs{grid-template-columns:repeat(3,1fr)}.chs button{grid-template-columns:auto 1fr;column-gap:13px;align-items:center;border-top:1px solid var(--line);padding:14px 16px}.chs button:nth-child(3n+1){border-left:0}.chs button:nth-child(-n+3){border-top:0}.chs .mi{width:36px;height:36px;margin:0;grid-row:1 / 3}.chs b{align-self:end}.chs small{align-self:start}}@media(max-width:640px){.avh{display:block}.chs button{display:grid;grid-template-columns:1fr;justify-items:center;text-align:center;padding:14px 4px 12px}.chs .mi{grid-row:auto;margin-bottom:8px}.chs b{font-size:14px}}.ppl{margin-top:clamp(36px,4vw,60px)}.ppl .wh{min-height:60px}.ppl .seg{grid-template-columns:repeat(3,auto)}.ppl .seg button{padding:0 16px}.ring{position:relative;height:420px;overflow:hidden;background:radial-gradient(circle at center,var(--line) 1px,transparent 1.2px) 0 0/20px 20px,var(--bg)}.ring svg.ln{position:absolute;inset:0;width:100%;height:100%;fill:none;stroke:var(--mute);stroke-dasharray:3 6}.ring svg.ln marker{overflow:visible}.per{position:absolute;width:232px;translate:-50% -50%;border:1px solid var(--line);border-radius:6px;background:var(--pan);padding:14px 16px 12px;display:grid;grid-template-columns:auto 1fr;gap:0 13px;align-items:center}.per .av{width:40px;height:40px}.per h3{font-size:17px}.per dl{grid-column:1/-1;margin:12px 0 0;font-size:14.5px}.per dl div{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:7px 0;border-top:1px solid var(--line)}.per dt{color:var(--mute)}.per dd{margin:0;display:flex;align-items:center;gap:8px;font-weight:560;font-variant-numeric:tabular-nums;white-space:nowrap}.per .mi{width:18px;height:18px}.per.you{border-color:var(--fg)}.lock{position:absolute;width:58px;height:58px;margin:-29px;border:1px solid var(--dash);border-radius:6px;background:var(--bg);animation:lock-shut 7s infinite}.pay{position:absolute;left:0;top:0;width:36px;height:36px;margin:-18px;border-radius:28%;animation:pay 7s cubic-bezier(.5,0,.2,1) infinite;animation-delay:0s,0s}.phase{position:absolute;translate:-50% -50%;display:grid;text-align:center;font-size:15px;font-weight:500;background:var(--bg);padding:4px 12px;white-space:nowrap}.phase span{grid-area:1/1;opacity:0;animation:phase 7s infinite}.phase span:nth-child(2){animation-name:phase-2}.phase span:nth-child(3){animation-name:phase-3;color:var(--ok)}@keyframes pay{0%{opacity:0;transform:translate(var(--x0),var(--y0)) scale(.6)}7%{opacity:1;transform:translate(var(--x0),var(--y0))}34%,58%{opacity:1;transform:translate(var(--xm),var(--ym))}86%{opacity:1;transform:translate(var(--x1),var(--y1))}93%,to{opacity:0;transform:translate(var(--x1),var(--y1)) scale(.6)}}@keyframes lock-shut{0%,32%{border-color:var(--dash);box-shadow:0 0 0 0 transparent}38%,58%{border-color:var(--fg);box-shadow:0 0 0 4px var(--line)}66%,to{border-color:var(--dash);box-shadow:0 0 0 0 transparent}}@keyframes phase{0%{opacity:0}6%,32%{opacity:1}36%,to{opacity:0}}@keyframes phase-2{0%,35%{opacity:0}39%,57%{opacity:1}61%,to{opacity:0}}@keyframes phase-3{0%,61%{opacity:0}66%,92%{opacity:1}98%,to{opacity:0}}@media(prefers-reduced-motion:reduce){.pay{transform:translate(var(--xm),var(--ym))}.phase span:nth-child(2){opacity:1}}.pps{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:24px;align-items:center;padding:24px;border-top:1px solid var(--line);min-height:116px}.pps .dis{font-size:clamp(26px,2.4vw,36px);line-height:1.05}.ring.narrow{height:540px}.narrow .per{width:142px;padding:11px 11px 8px}.narrow .av{width:28px;height:28px}.narrow dl{margin-top:8px;font-size:13px}.narrow dt{display:none}.narrow dd:before{content:attr(data-sign);font-weight:400;color:var(--mute);min-width:7px}.narrow .lock{width:46px;height:46px;margin:-23px}.narrow .pay{width:28px;height:28px;margin:-14px}.narrow .phase{display:none}@media(max-width:760px){.ppl .wh{flex-wrap:wrap;padding-block:10px}.pps{grid-template-columns:1fr;gap:10px;padding:18px}}.src{display:grid;grid-template-columns:minmax(0,.92fr) minmax(0,1.08fr);gap:clamp(28px,5vw,84px);align-items:center}.src .lead{margin:22px 0 26px}.osf{margin:34px 0 0;border-top:1px solid var(--line);font-size:15px}.osf div{display:grid;grid-template-columns:1fr 1fr;gap:16px;padding:11px 0;border-bottom:1px solid var(--line)}.osf dt{color:var(--mute)}.osf dd{margin:0;font-weight:500}.code pre{margin:0;padding:20px;overflow:auto;font-size:13px;line-height:1.7;height:340px;tab-size:2}.code pre i{font-style:normal;color:var(--mute)}.code pre b{font-weight:400;color:var(--hot)}.code .cx{border-top:1px solid var(--line);padding:15px 20px 16px;font-size:15px;color:var(--mute);min-height:78px}@media(max-width:900px){.src{grid-template-columns:minmax(0,1fr)}}.app{display:grid;grid-template-columns:232px minmax(0,1fr);min-height:100vh}.side{position:sticky;top:0;height:100vh;border-right:1px solid var(--line);padding:18px 14px 16px;display:flex;flex-direction:column;gap:18px;z-index:5;background:var(--bg)}.side .brand{padding:4px 8px}.srch{display:flex;align-items:center;gap:10px;height:38px;padding:0 10px;border:1px solid var(--line);border-radius:4px;background:var(--pan);color:var(--mute);font-size:14.5px;text-align:left}.srch kbd{margin-left:auto}kbd{font:500 12px/1 Geist,sans-serif;border:1px solid var(--line);border-radius:3px;padding:4px 6px;color:var(--mute)}.srch:hover{border-color:var(--mute)}.nav{display:grid;gap:2px}.nav button{display:flex;align-items:center;gap:11px;height:40px;padding:0 10px;border:0;border-radius:4px;background:none;color:var(--mute);font-weight:500;font-size:15px;text-align:left}.nav button:hover{color:var(--fg)}.nav [aria-current=page]{background:var(--pan2);color:var(--fg)}.nav svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.5}.nav em{margin-left:auto;font-style:normal;font-size:13px;color:var(--mute);font-variant-numeric:tabular-nums}.side .bt{margin-top:auto;display:grid;gap:10px}.seg{display:grid;grid-template-columns:1fr 1fr;border:1px solid var(--line);border-radius:4px;padding:3px;background:var(--pan)}.seg button{border:0;background:none;height:32px;border-radius:2px;font-size:14px;font-weight:500;color:var(--mute)}.seg [aria-pressed=true]{background:var(--fg);color:var(--bg)}#who{justify-content:flex-start;min-height:42px;padding:0 12px}.page{padding:22px 28px 40px;max-width:1560px}.top{display:flex;align-items:end;justify-content:space-between;gap:20px;flex-wrap:wrap;margin-bottom:20px;min-height:44px}.top h1{font-size:34px;letter-spacing:-.04em;line-height:1.1}.top dl{display:flex;gap:30px;margin:0;font-size:14px}.top dt{color:var(--mute)}.top dd{margin:0;font-weight:560;font-variant-numeric:tabular-nums}.sg{display:grid;grid-template-columns:minmax(340px,410px) minmax(0,1fr);gap:18px;align-items:start}.vw{background:none;display:grid;grid-template-rows:auto minmax(340px,46vh) auto}.vw .wh{background:var(--pan)}.flow{list-style:none;display:grid;grid-template-columns:repeat(4,1fr);margin:0;padding:0;border-top:1px solid var(--line);background:var(--pan)}.flow li{padding:13px 16px;font-size:14px;color:var(--mute);border-left:1px solid var(--line);position:relative}.flow li:first-child{border:0}.flow li:before{content:"";position:absolute;left:0;top:-1px;height:2px;width:calc(var(--v, 0) * 100%);background:var(--fg);transition:width .4s}.flow .on{color:var(--fg);font-weight:500}.flow .ok:before{background:var(--acc)}.bd{padding:16px 18px 18px}.fld{border:1px solid var(--line);border-radius:4px;padding:12px 14px;background:var(--bg)}.lt .fld{background:#f5f6f7}.fld:focus-within{border-color:var(--fg)}.fld>div{display:flex;align-items:center;justify-content:space-between;gap:10px}.fld label,.fld small,.fld .l{font-size:14px;color:var(--mute)}.fld input,.fld output{flex:1;width:100%;border:0;background:none;padding:6px 0 4px;font:480 38px/1.1 Funnel,sans-serif;letter-spacing:-.045em;outline:0;overflow:hidden}.pct{display:flex;gap:5px}.pct button{border:1px solid var(--line);border-radius:3px;background:none;height:24px;padding:0 8px;font-size:12.5px;color:var(--mute)}.pct button:hover{color:var(--fg);border-color:var(--mute)}.sel{flex:none;display:flex;align-items:center;gap:10px;height:46px;padding:0 12px 0 11px;border:1px solid var(--line);border-radius:4px;background:var(--pan2);text-align:left;line-height:1.2}.sel:hover{border-color:var(--mute)}.sel b{display:block;font-weight:560;font-size:15px}.sel small{display:block;font-size:12.5px!important;white-space:nowrap;max-width:112px;overflow:hidden;text-overflow:ellipsis}.sel .mi{width:20px;height:20px}.flip{display:grid;place-items:center;width:32px;height:32px;margin:-9px auto;position:relative;border:1px solid var(--line);border-radius:4px;background:var(--pan);padding:0}.flip:hover{background:var(--fg);color:var(--bg)}.facts{margin:12px 0 14px;font-size:14.5px}.facts div{display:flex;justify-content:space-between;align-items:center;gap:12px;min-height:35px;border-bottom:1px solid var(--line)}.facts dt{color:var(--mute)}.facts dd{margin:0;text-align:right;font-weight:500;font-variant-numeric:tabular-nums}.facts input{width:104px;height:26px;text-align:right;border:0;padding:0;background:none;outline-offset:4px}.tk .btn{width:100%}.pair{display:grid;gap:8px}.say{padding:10px 12px;border:1px solid var(--line);border-radius:4px;font-size:14.5px;margin-bottom:12px}.say button{border:0;background:none;padding:0;font-weight:560;color:var(--hot)}.under{font-size:14px;color:var(--mute);margin-top:12px}.run h2{font-size:30px;line-height:1.08}.run h2+p{margin:8px 0 18px;color:var(--mute);font-size:15px}.run h2+p b{color:var(--fg);font-weight:560}.low{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:18px;margin-top:18px}.low.one{grid-template-columns:minmax(0,1fr)}.alts button{width:100%;display:grid;grid-template-columns:auto 104px 1fr auto auto;gap:16px;align-items:center;text-align:left;padding:0 18px;height:52px;border:0;border-bottom:1px solid var(--line);background:none;font-size:14.5px}.alts button:last-child{border:0}.alts button:before{content:"";width:14px;height:14px;border:1px solid var(--mute);border-radius:50%}.alts [aria-pressed=true]:before{border:4px solid var(--fg)}.alts button:hover,.alts [aria-pressed=true]{background:var(--pan2)}.alts b{font-weight:560}.alts small{font-size:14px;color:var(--mute);white-space:nowrap}.empty{color:var(--mute);padding:22px 18px;font-size:15px}.steps{list-style:none;margin:0;padding:0}.steps li{display:grid;grid-template-columns:auto 1fr auto;gap:1px 12px;align-items:center;padding:11px 18px;border-bottom:1px solid var(--line);font-size:14.5px}.steps li:last-child{border:0}.steps b{font-weight:560}.steps small{grid-column:2/-1;font-size:14px;color:var(--mute)}.st{font-size:14px;color:var(--mute);font-weight:500}.st.on{color:var(--fg)}.st.ok{color:var(--ok)}.proof{padding:14px 18px 16px;font-size:14.5px}.proof>p{margin-top:14px}.proof code{display:block;font-size:12.5px;line-height:1.55;overflow-wrap:anywhere;color:var(--mute);margin:3px 0 10px}.proof .p{display:grid;grid-template-columns:112px 1fr;gap:18px}.proof .p svg{width:112px;height:112px;color:var(--fg)}.tw{overflow-x:auto}.tw table td:first-child,.tw table th:first-child{padding-left:18px}.tw table td:last-child,.tw table th:last-child{padding-right:18px}.tw tbody tr:last-child td{border:0}.tw tbody tr:hover td{background:var(--pan2)}.tw td.r,.tw th.r{padding-right:30px}.bg .tw small{font-size:13px}@media(min-width:861px)and (max-width:1500px){.bg .tw td .a small{max-width:74px;overflow:hidden;text-overflow:ellipsis;display:inline-block;vertical-align:bottom}}.dp{position:relative}.dp:before{content:"";position:absolute;right:26px;top:9px;bottom:9px;width:calc(var(--d) * 1.1px);background:repeating-linear-gradient(270deg,color-mix(in srgb,var(--acc) 50%,transparent) 0 3px,transparent 3px 5px);opacity:.75}.dp span{position:relative}.tw td{white-space:nowrap}.bg{display:grid;grid-template-columns:344px minmax(0,1fr);gap:18px;align-items:start}.mx{display:grid;gap:0;align-items:center;justify-items:center;padding:14px 16px 16px}.mx .mi{width:15px;height:15px;margin:5px 0}.mx button{width:100%;aspect-ratio:1;border:0;background:none;padding:0;display:grid;place-items:center;border-radius:3px}.mx button:before{content:"";width:max(3px,calc(var(--r) * 100%));aspect-ratio:1;background:var(--fg)}.mx button.z:before{opacity:.28}.mx button:hover,.mx button:focus-visible{background:var(--pan2)}.mx button:hover:before,.mx [aria-pressed=true]:before{background:var(--acc);opacity:1}.mxc{padding:12px 18px;border-top:1px solid var(--line);font-size:14px;color:var(--mute);min-height:66px}.alo{display:flex;height:34px;gap:2px;margin:18px}.alo i{display:block;background:repeating-linear-gradient(90deg,var(--fg) 0 4px,transparent 4px 6px);opacity:var(--o)}@media(max-width:1180px){.sg,.bg,.low{grid-template-columns:minmax(0,1fr)}}@media(max-width:1400px){.h2{display:none}}@media(max-width:860px){.app{grid-template-columns:minmax(0,1fr);grid-template-rows:auto 1fr}.tw table td:first-child,.tw table th:first-child{padding-left:14px!important}.tw table td:last-child,.tw table th:last-child{padding-right:14px!important}.side{position:sticky;height:auto;flex-direction:row;align-items:center;padding:10px 18px;border-right:0;border-bottom:1px solid var(--line);gap:10px}.side .srch{width:38px;padding:0;justify-content:center;font-size:0;margin-left:auto}.srch kbd{display:none}.side .bt{margin:0;display:flex}.side .seg{width:172px}.side .brand{font-size:0;gap:0;padding-inline:0}#theme{display:none}.nav{position:fixed;left:0;right:0;bottom:0;grid-template-columns:repeat(4,1fr);background:var(--bg);border-top:1px solid var(--line);padding:6px 8px calc(6px + env(safe-area-inset-bottom));z-index:6}.nav button{flex-direction:column;gap:3px;height:48px;justify-content:center;font-size:12.5px;padding:0}.nav em{display:none}.page{padding:18px 18px 90px}.top dl{gap:20px}.hide{display:none}.tw table{font-size:14.5px}.tw td small{display:block}.tw td.r,.tw th.r{padding-right:10px}.dp:before{display:none}.top h1{font-size:30px}}dialog{border:1px solid var(--line);border-radius:6px;padding:0;width:min(480px,calc(100vw - 24px));color:var(--fg);background:var(--pan);box-shadow:0 30px 90px #000000a6}dialog::backdrop{background:#000000a6}#pick-g{padding:6px}#pick-g button,#pal-l button{width:100%;display:grid;grid-template-columns:auto 1fr auto;gap:13px;align-items:center;border:0;border-radius:3px;background:none;padding:0 12px;height:46px;text-align:left}#pick-g button:hover,#pal-l button:hover,#pal-l [aria-selected=true]{background:var(--pan2)}#pick-g [aria-pressed=true]{background:var(--fg);color:var(--bg)}#pick-g b,#pal-l b{font-weight:560}#pick-g small{color:inherit;opacity:.7;font-size:14px;margin-left:8px}#pal{width:min(620px,calc(100vw - 24px));margin-top:14vh}#pal input{width:100%;border:0;border-bottom:1px solid var(--line);background:none;height:58px;padding:0 20px;font-size:17px;outline:0}#pal-l{padding:6px;max-height:50vh;overflow:auto}#pal-l small{color:var(--mute);font-size:14px}#rcd{width:min(620px,calc(100vw - 24px));background:none;border:0}#rcd .x{display:flex;gap:8px;justify-content:flex-end;padding:12px 0 0}#toast{position:fixed;inset:auto auto 26px 50%;margin:0;border:0;translate:-50% 14px;opacity:0;pointer-events:none;background:#fff;color:#060607;padding:12px 18px;border-radius:4px;font-weight:500;font-size:15px;transition:.2s;max-width:min(560px,92vw);z-index:40;box-shadow:0 12px 40px #0006}#toast.on{opacity:1;translate:-50% 0}@media(max-width:860px){#toast{bottom:84px}}#who{gap:10px}#who .av{width:22px;height:22px}.av{display:block;flex:none;border-radius:3px;background:var(--pan2)}.wl{padding:6px}.wl button,.wl a{width:100%;display:grid;grid-template-columns:30px 1fr auto;gap:13px;align-items:center;height:54px;padding:0 12px;border:0;border-radius:3px;background:none;text-align:left;text-decoration:none}.wl button:hover,.wl a:hover{background:var(--pan2)}.wl img{width:30px;height:30px;border-radius:6px}.wl b{font-weight:560}.wl small{font-size:14px;color:var(--mute)}.wd{padding:18px}.wd p{font-size:15px;color:var(--mute)}.wid{display:grid;grid-template-columns:44px 1fr auto;gap:14px;align-items:center;margin-bottom:14px}.wid .av{width:44px;height:44px}.wid b{display:block;font-weight:560}.wid small{color:var(--mute);font-size:14px}.wd .facts{margin:14px 0 16px}.wd .facts dt{display:flex;align-items:center;gap:10px}.wd .pair{margin-top:14px}.wd .act2{display:grid;grid-template-columns:1fr 1fr;gap:8px}@media(max-width:860px){#who{display:inline-flex;width:38px;min-height:38px;padding:0;justify-content:center;font-size:0;gap:0}}.inv{padding:16px 18px 18px}.inv p{font-size:15px;color:var(--mute);margin-bottom:14px}.inv>div{display:grid;grid-template-columns:1fr auto;gap:8px}.inv input{height:40px;border:1px solid var(--line);border-radius:4px;background:var(--bg);padding:0 12px;font-size:14.5px;text-overflow:ellipsis}.inv .btn{min-height:40px}@keyframes rise{0%{transform:translateY(112%)}}@keyframes lift{0%{opacity:0;transform:translateY(18px)}}@keyframes show{0%{opacity:0}}#intro{position:fixed;inset:0;z-index:60;pointer-events:none;--left: max(32px, (100vw - 1360px) / 2);animation:intro-gone 0s 1.75s forwards}#intro .veil{position:absolute;inset:0;background:#060607;animation:intro-veil .6s .95s cubic-bezier(.4,0,.2,1) forwards}#intro .brand{position:absolute;left:var(--left);top:20px;height:24px;color:#f3f4f6;transform-origin:0 50%;animation:intro-land .8s .9s cubic-bezier(.65,0,.2,1) both}#intro .a{animation:intro-a .75s .05s cubic-bezier(.16,1,.3,1) both}#intro .b{animation:intro-b .75s .05s cubic-bezier(.16,1,.3,1) both}#intro span{animation:intro-word .6s .4s cubic-bezier(.16,1,.3,1) both}@keyframes intro-a{0%{opacity:0;transform:translate(34px,-9px)}}@keyframes intro-b{0%{opacity:0;transform:translate(-34px,9px)}}@keyframes intro-word{0%{opacity:0;clip-path:inset(-10% 100% -10% 0);transform:translate(-10px)}to{clip-path:inset(-10% -4% -10% 0)}}@keyframes intro-land{0%{transform:translate(calc(50vw - var(--left) - 118px),calc(50vh - 32px)) scale(2.4)}}@keyframes intro-veil{to{opacity:0}}@keyframes intro-gone{to{visibility:hidden}}h1 .ln{display:block;overflow:clip;padding-bottom:.14em;margin-bottom:-.14em}h1 .ln>span{display:block}html:not(.ready) .hero .ln>span{animation:rise 1s 1.05s cubic-bezier(.16,1,.3,1) both}html:not(.ready) .hero .ln+.ln>span{animation-delay:1.14s}html:not(.ready) .hero .lead{animation:lift .8s 1.3s cubic-bezier(.16,1,.3,1) both}html:not(.ready) .hero .cta{animation:lift .8s 1.4s cubic-bezier(.16,1,.3,1) both}html:not(.ready) .hero .dock{animation:lift .9s 1.5s cubic-bezier(.16,1,.3,1) both}html:not(.ready) #head .brand{animation:show 0s 1.7s both}html:not(.ready) #head nav,html:not(.ready) #head .btn{animation:show .6s 1.4s both}html.ready #intro{display:none}@media(max-width:640px){#intro{--left: 18px}#intro .brand{--mid: 98px}}.v-home,.v-app{transition:opacity .18s}html.leaving .v-home,html.leaving .v-app{opacity:0}html.entering .side{animation:enter-side .6s cubic-bezier(.16,1,.3,1) both}html.entering .v-app .top{animation:lift .6s .06s cubic-bezier(.16,1,.3,1) both}html.entering #card{animation:lift .7s .12s cubic-bezier(.16,1,.3,1) both}html.entering .vw{animation:show .7s .3s both}html.entering #side,html.entering #p-book,html.entering #p-activity,html.entering #p-balances{animation:lift .7s .34s cubic-bezier(.16,1,.3,1) both}html.entering .v-home{animation:show .5s both}@keyframes enter-side{0%{opacity:0;transform:translate(-18px)}}@media(max-width:860px){html.entering .side{animation:show .4s both}}.wait{margin:4px 0 16px}.wait>div:last-child{display:flex;justify-content:space-between;gap:14px;margin-top:10px;font-size:14.5px}.wait [data-since]{color:var(--mute);font-variant-numeric:tabular-nums}.sweep{position:relative;height:10px;--u: calc(100% / 36);background:repeating-linear-gradient(90deg,var(--line) 0 calc(var(--u) * .62),transparent 0 var(--u))}.sweep:after{content:"";position:absolute;inset:0;background:repeating-linear-gradient(90deg,var(--fg) 0 calc(var(--u) * .62),transparent 0 var(--u));-webkit-mask:linear-gradient(90deg,transparent,#000 45%,#000 55%,transparent) no-repeat;mask:linear-gradient(90deg,transparent,#000 45%,#000 55%,transparent) no-repeat;-webkit-mask-size:46% 100%;mask-size:46% 100%;animation:sweep 2.2s cubic-bezier(.45,0,.55,1) infinite}@keyframes sweep{0%{-webkit-mask-position:-90% 0;mask-position:-90% 0}to{-webkit-mask-position:190% 0;mask-position:190% 0}}.busy{display:inline-flex;gap:3px;margin-left:8px;vertical-align:middle}.btn .busy{margin-left:0}.busy i{width:5px;height:5px;background:currentColor;animation:busy 1.05s infinite}.busy i:nth-child(2){animation-delay:.14s}.busy i:nth-child(3){animation-delay:.28s}@keyframes busy{0%,70%,to{opacity:.25}35%{opacity:1}}.sk i{display:block;margin-bottom:10px;border-radius:4px;background:linear-gradient(90deg,var(--pan2) 30%,var(--line) 50%,var(--pan2) 70%) 0 0/300% 100%;animation:skeleton 1.8s linear infinite}@keyframes skeleton{0%{background-position:100% 0}to{background-position:-50% 0}}.swap-in{animation:lift .5s cubic-bezier(.16,1,.3,1)}@media(prefers-reduced-motion:reduce){#intro{display:none}.sweep:after{-webkit-mask:none;mask:none;clip-path:inset(0 60% 0 0)}}</style>\n</head>\n<body data-view="home" class="dk">\n<svg width="0" height="0" style="position: absolute" aria-hidden="true">\n<symbol id="mark" viewBox="0 0 64 64">\n<path class="a" d="M55 8V19H23.75a3.75 3.75 0 0 0 0 7.5H33.8L26.8 37.5H23.75A14.75 14.75 0 0 1 23.75 8Z" />\n<path class="b" d="M9 56V45H40.25a3.75 3.75 0 0 0 0-7.5H30.2L37.2 26.5H40.25A14.75 14.75 0 0 1 40.25 56Z" />\n</symbol>\n</svg>\n<canvas id="gl" aria-hidden="true"></canvas>\n<div id="intro" aria-hidden="true">\n<div class="veil"></div>\n<div class="brand">\n<svg viewBox="0 0 64 64">\n<path class="a" d="M55 8V19H23.75a3.75 3.75 0 0 0 0 7.5H33.8L26.8 37.5H23.75A14.75 14.75 0 0 1 23.75 8Z" />\n<path class="b" d="M9 56V45H40.25a3.75 3.75 0 0 0 0-7.5H30.2L37.2 26.5H40.25A14.75 14.75 0 0 1 40.25 56Z" /></svg\n><span>Splyce</span>\n</div>\n</div>\n<main class="v-home">\n<div id="head">\n<div class="w">\n<a class="brand" href="/" data-go="home"\n><svg aria-hidden="true"><use href="#mark" /></svg>Splyce</a\n>\n<nav aria-label="Main">\n<a href="#people">How it works</a><a href="#networks">Networks</a><a href="#security">Security</a\n><a href="#developers">Developers</a><a href="#source">Open source</a><a href="#token">Token</a>\n</nav>\n<a class="btn" href="/app" data-go="app">Open app</a>\n</div>\n</div>\n<section class="hero" id="hero">\n<div class="w">\n<div class="t">\n<h1>\n<span class="ln"><span>People are</span></span> <span class="ln"><span>the bridge</span></span>\n</h1>\n<p class="lead">\nYou have Bitcoin and want Solana. Someone out there has Solana and wants Bitcoin. Splyce links your two payments: everyone\ngets paid, or everyone gets refunded.\n</p>\n<div class="cta"><a class="btn" href="/app" data-go="app">Open app</a><a class="btn o" href="#people">See how it works</a></div>\n</div>\n<div class="dock">\n<div class="win ask" id="ask">\n<div>\n<label for="hs-amt">You give</label>\n<div class="v">\n<input id="hs-amt" inputmode="decimal" autocomplete="off" value="0.05" /><button\nclass="pick"\nid="hs-give"\naria-haspopup="dialog"\n></button>\n</div>\n</div>\n<button class="sw" id="hs-flip" aria-label="Switch the two coins">\n<svg width="16" height="16" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.6">\n<path d="M2 6h13m0 0-3-3m3 3-3 3M16 12H3m0 0 3-3m-3 3 3 3" />\n</svg>\n</button>\n<div>\n<span class="l">You receive</span>\n<div class="v"><output id="hs-get">0</output><button class="pick" id="hs-want" aria-haspopup="dialog"></button></div>\n</div>\n<div class="how"><span class="l">Route</span><b id="hs-how">Looking for a route</b></div>\n<div class="go"><a class="btn" id="hgo" href="/app" data-go="app">Swap</a></div>\n<dl class="stat">\n<div>\n<dt>Open offers, practice network</dt>\n<dd id="m-offers">–</dd>\n</div>\n<div>\n<dt>Value on offer</dt>\n<dd id="m-value">–</dd>\n</div>\n<div>\n<dt>Swaps settled</dt>\n<dd id="m-swaps">–</dd>\n</div>\n<div>\n<dt>Average time</dt>\n<dd id="m-time">–</dd>\n</div>\n</dl>\n</div>\n</div>\n</div>\n</section>\n<section class="sec avail" aria-labelledby="av-h">\n<div class="w">\n<div class="avh">\n<h3 id="av-h">Nine blockchains to swap between</h3>\n<p>Open in practice mode. Pick the coin you want to receive.</p>\n</div>\n<div class="chs" id="chs"></div>\n</div>\n</section>\n<section class="sec" id="people">\n<div class="w pad">\n<div class="two">\n<h2>Every swap is a deal between people</h2>\n<p class="lead">\nNo pool, no custodian, no wrapped coin. Splyce finds people whose wishes fit together, then makes sure they all pay each other\nor nobody does.\n</p>\n</div>\n<div class="win ppl">\n<div class="wh">\n<div class="seg" id="pp-n" role="group" aria-label="Number of people">\n<button data-n="2">Two people</button><button data-n="3">Three</button><button data-n="4">Four</button>\n</div>\n<span>An example, at today\'s prices</span>\n</div>\n<div class="ring" id="pp"></div>\n<div class="pps">\n<p class="dis" id="pp-h"></p>\n<p class="mute" id="pp-p"></p>\n</div>\n</div>\n</div>\n</section>\n<section class="sec how-s" id="protocol">\n<div class="w">\n<div class="pin">\n<div class="in">\n<h2>One missing payment undoes them all</h2>\n<ol class="stp" id="hs"></ol>\n</div>\n<div class="view" id="hv">\n<div class="cap">\n<div>\n<div class="dis num" id="hv-b"></div>\n<p id="hv-s"></p>\n</div>\n</div>\n</div>\n</div>\n</div>\n</section>\n<section class="lt">\n<div class="w pad">\n<div class="two in">\n<h2>A bridge holds everyone\'s coins. Splyce holds none.</h2>\n<p class="lead">\nYour coin waits in a lock on its own chain. That lock can pay the person you agreed with, or pay you back. Nothing else.\n</p>\n</div>\n<div class="duo">\n<div>\n<div class="pic" id="p-vault"></div>\n<h3>Lock-and-mint bridge</h3>\n<dl>\n<div>\n<dt>You receive</dt>\n<dd>A wrapped copy, backed by a vault</dd>\n</div>\n<div>\n<dt>Coins wait in</dt>\n<dd>One vault shared by everybody</dd>\n</div>\n<div>\n<dt>If it stops</dt>\n<dd>You wait for the operator</dd>\n</div>\n</dl>\n</div>\n<div>\n<div class="pic" id="p-link"></div>\n<h3>Splyce</h3>\n<dl>\n<div>\n<dt>You receive</dt>\n<dd>The native coin, on its own chain</dd>\n</div>\n<div>\n<dt>Coins wait in</dt>\n<dd>A lock per payment, each on its own chain</dd>\n</div>\n<div>\n<dt>If it stops</dt>\n<dd>The deadline passes and you take your coins back</dd>\n</div>\n</dl>\n</div>\n</div>\n</div>\n</section>\n<section class="sec" id="networks">\n<div class="w pad">\n<div class="two in">\n<h2>Nine networks, one book</h2>\n<p class="lead">Each square is one second. The bright ones are first confirmations, at the real pace of every chain.</p>\n</div>\n<div class="win nt" id="rh">\n<table>\n<thead>\n<tr>\n<th>Network</th>\n<th>One minute</th>\n<th class="h">First confirmation</th>\n<th class="h">Lock contract</th>\n<th>Open on</th>\n</tr>\n</thead>\n<tbody id="nt"></tbody>\n</table>\n</div>\n<p class="mute in" id="ch-note" style="margin-top: 18px; max-width: 78ch; font-size: 15px"></p>\n</div>\n</section>\n<section class="lt" id="security">\n<div class="w pad">\n<div class="two in">\n<h2>Deadlines live in the contract, not with us</h2>\n<div>\n<p class="lead">\nSplyce cannot move locked coins, extend a deadline or change who gets paid. Drag the clock to see who can act.\n</p>\n<div class="cta" style="margin-top: 22px">\n<button class="btn" id="noshow">Run a no-show test</button\n><a class="btn o" href="/SplyceLock.sol" target="_blank" rel="noopener">Read the contract</a>\n</div>\n</div>\n</div>\n<div class="win" style="margin-top: clamp(36px, 4vw, 60px)">\n<div class="clk" style="margin: 0; border-bottom: 1px solid var(--line)">\n<div>\n<div id="ck-l"></div>\n<input\nclass="rg"\nid="ck-r"\ntype="range"\nmin="0"\nmax="210"\nstep="5"\nvalue="70"\naria-label="Time since the swap started, in minutes"\n/>\n</div>\n<div>\n<div class="big num" id="ck"></div>\n<p id="ck-t" style="margin-top: 12px; min-height: 72px"></p>\n<p class="mute" style="font-size: 14px; margin-top: 8px">Three people, testnet settings.</p>\n</div>\n</div>\n<dl class="know">\n<div>\n<dt>Matching can take time</dt>\n<dd>Rare pairs wait longer. An open offer costs nothing, stays live while the page is open, and can be cancelled.</dd>\n</div>\n<div>\n<dt>The rate is fixed at the start</dt>\n<dd>If the market moves while people lock, you still get the amount you agreed to.</dd>\n</div>\n<div>\n<dt>Collect before the deadline</dt>\n<dd>Practice does it for you. On testnet you confirm in your wallet, and late coins return to the sender.</dd>\n</div>\n<div>\n<dt>Not audited yet</dt>\n<dd>\nThe contract runs on testnets only and does not accept real funds. Bitcoin, Solana and Sui are practice only for now.\n</dd>\n</div>\n</dl>\n</div>\n</div>\n</section>\n<section class="sec" id="receipts">\n<div class="w pad">\n<div class="rc">\n<div class="in" style="padding-right: clamp(24px, 6vw, 100px)">\n<h2>A receipt anyone can check</h2>\n<p class="lead" style="margin-top: 22px">\nThe pattern is the hash itself: 256 squares, one for each bit. The secret on the receipt must produce that exact pattern, so\nno one has to take our word for it.\n</p>\n</div>\n<div id="receipt"></div>\n</div>\n</div>\n</section>\n<section class="sec" id="developers">\n<div class="w pad">\n<div class="two in">\n<h2>Built for agents and desks</h2>\n<p class="lead">\nThe app and the API share one book. Quote, start, lock and collect over plain HTTP. Every new account comes with practice\nbalances.\n</p>\n</div>\n<div class="win dev">\n<div>\n<table class="ep">\n<thead>\n<tr>\n<th>Method</th>\n<th>Endpoint</th>\n<th>Purpose</th>\n</tr>\n</thead>\n<tbody id="ep"></tbody>\n</table>\n</div>\n<div>\n<div class="tabs" id="tabs" role="group" aria-label="API calls"></div>\n<pre id="snip" tabindex="0"></pre>\n<div style="padding: 0 20px 18px"><button class="btn o s" id="copy">Copy</button></div>\n</div>\n</div>\n</div>\n</section>\n<section class="sec" id="source">\n<div class="w pad">\n<div class="src">\n<div class="in">\n<h2 id="os-h"></h2>\n<p class="lead" id="os-p"></p>\n<div class="cta">\n<a class="btn" data-github target="_blank" rel="noopener" hidden>View on GitHub</a\n><a class="btn o" href="/SplyceLock.sol" target="_blank" rel="noopener">Read the contract</a>\n</div>\n<dl class="osf">\n<div>\n<dt>Licence</dt>\n<dd>MIT</dd>\n</div>\n<div>\n<dt>Ways a lock can end</dt>\n<dd>Two: pay the receiver, or refund the sender</dd>\n</div>\n<div>\n<dt>Keys that can move locked coins</dt>\n<dd>None</dd>\n</div>\n<div>\n<dt>Audit</dt>\n<dd>Not yet</dd>\n</div>\n</dl>\n</div>\n<div class="win code">\n<div class="tabs" id="os-tabs" role="group" aria-label="Contract functions"></div>\n<pre id="os-code" tabindex="0"></pre>\n<p class="cx" id="os-say"></p>\n</div>\n</div>\n</div>\n</section>\n<section class="bl" id="token">\n<div class="w pad">\n<div class="rc">\n<div class="in" style="padding-right: clamp(24px, 4vw, 70px)">\n<h2>$SPLYCE is the bond behind every confirmation</h2>\n<p class="lead" style="margin: 22px 0 28px">\nWatchers will confirm locks on every chain, so a swap needs a single signature. They post $SPLYCE as a bond and lose it if\nthey lie. This is planned, and swapping works without the token today.\n</p>\n<table>\n<tbody id="tk"></tbody>\n</table>\n<div class="cta" id="tk-b" style="margin-top: 20px"></div>\n</div>\n<div id="p-coin" style="height: clamp(360px, 44vw, 640px)"></div>\n</div>\n</div>\n</section>\n<footer class="sec">\n<div class="w">\n<div class="fin" id="p-word"></div>\n<div class="f">\n<a class="brand" href="/" data-go="home"\n><svg aria-hidden="true"><use href="#mark" /></svg>Splyce</a\n><a href="#people">How it works</a><a href="#security">Security</a><a href="#developers">Developers</a\n><a href="/SplyceLock.sol" target="_blank" rel="noopener">Lock contract</a\n><a data-github target="_blank" rel="noopener" hidden>GitHub</a><span id="links"></span\n><a class="btn s" href="/app" data-go="app">Open app</a>\n</div>\n<div class="g"><span>Practice balances have no value. The lock contract has not been audited.</span><span id="px"></span></div>\n</div>\n</footer>\n</main>\n<div class="app v-app">\n<aside class="side">\n<a class="brand" href="/" data-go="home"\n><svg aria-hidden="true"><use href="#mark" /></svg>Splyce</a\n><button class="srch" id="srch" aria-label="Search and commands">\n<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6">\n<circle cx="7" cy="7" r="5" />\n<path d="m11 11 4 4" /></svg\n>Search<kbd>Ctrl K</kbd>\n</button>\n<nav class="nav" id="nav" aria-label="App"></nav>\n<div class="bt">\n<div class="seg" id="nets" role="group" aria-label="Network">\n<button data-net="practice">Practice</button><button data-net="testnet">Testnet</button>\n</div>\n<button class="btn o s" id="theme">Light theme</button><button class="btn o" id="who" aria-haspopup="dialog"></button>\n</div>\n</aside>\n<main class="page" id="page">\n<div class="top">\n<h1 id="pg-t">Swap</h1>\n<dl>\n<div>\n<dt id="stat-h">Settled in practice</dt>\n<dd id="s-n">0</dd>\n</div>\n<div>\n<dt>Value settled</dt>\n<dd id="s-usd">$0</dd>\n</div>\n<div>\n<dt>Average time</dt>\n<dd id="s-t">–</dd>\n</div>\n</dl>\n</div>\n<div id="p-swap">\n<div class="sg">\n<section class="win tk" id="card" aria-live="polite">\n<div class="wh"><b>New swap</b></div>\n<div class="bd sk">\n<i style="height: 118px"></i><i style="height: 118px"></i><i style="height: 36px"></i><i style="height: 36px"></i\n><i style="height: 46px"></i>\n</div>\n</section>\n<div>\n<section class="win vw">\n<div class="wh"><b>Settlement</b><span id="ins-s"></span></div>\n<div class="view" id="stage">\n<div class="cap">\n<div>\n<div class="dis num" id="mid-b"></div>\n<p id="mid-p"></p>\n</div>\n</div>\n</div>\n<ol class="flow" id="flow"></ol>\n</section>\n<div class="low" id="side"></div>\n</div>\n</div>\n</div>\n<div id="p-book" hidden>\n<div class="bg">\n<section class="win">\n<div class="wh"><b>Pairs</b><span>Gives down, wants across</span></div>\n<div class="mx" id="mx"></div>\n<p class="mxc" id="mx-c"></p>\n</section>\n<div>\n<section class="win">\n<div class="wh"><b>Open offers</b><button class="lk" id="f-sort">Newest first</button></div>\n<div class="tw" id="grid"></div>\n</section>\n<section class="win" style="margin-top: 18px">\n<div class="wh"><b>Your offers</b></div>\n<div class="tw" id="mine"></div>\n</section>\n</div>\n</div>\n</div>\n<div id="p-activity" hidden>\n<section class="win">\n<div class="wh"><b>Your swaps</b></div>\n<div class="tw" id="hist"></div>\n</section>\n</div>\n<div id="p-balances" hidden>\n<section class="win">\n<div class="wh"><b id="bl-t">Practice balances</b><span id="bl-s"></span></div>\n<div class="alo" id="alo" aria-hidden="true"></div>\n<div class="tw" id="bal"></div>\n</section>\n</div>\n</main>\n</div>\n<dialog id="pick" aria-labelledby="pick-h">\n<div class="wh"><b id="pick-h"></b><button class="lk" data-close>Close</button></div>\n<div id="pick-g"></div>\n</dialog>\n<dialog id="wal" aria-labelledby="wal-h">\n<div class="wh"><b id="wal-h"></b><button class="lk" data-close>Close</button></div>\n<div id="wal-b"></div>\n</dialog>\n<dialog id="pal" aria-label="Search and commands">\n<input id="pal-i" placeholder="Try 0.1 btc to sol" autocomplete="off" aria-label="Command" />\n<div id="pal-l" role="listbox"></div>\n</dialog>\n<dialog id="rcd" aria-label="Receipt">\n<div id="rcd-b"></div>\n<div class="x">\n<a class="btn" id="rcd-d" download>Download</a\n><button class="btn o" data-close style="background: #060607; color: #fff">Close</button>\n</div>\n</dialog>\n<div id="toast" role="status" popover="manual"></div>\n<script>(()=>{var b={btc:{name:"Bitcoin",coin:"BTC",color:"#FF8A1F",icon:"bitcoin",secs:600},eth:{name:"Ethereum",coin:"ETH",color:"#7A8CFF",icon:"ethereum",secs:24,test:{id:11155111,name:"Ethereum Sepolia",rpc:"https://ethereum-sepolia-rpc.publicnode.com",scan:"https://sepolia.etherscan.io",conf:1}},sol:{name:"Solana",coin:"SOL",color:"#A05CFF",icon:"solana",secs:1},base:{name:"Base",coin:"ETH",color:"#1F3DFF",icon:"base",secs:2,test:{id:84532,name:"Base Sepolia",rpc:"https://sepolia.base.org",scan:"https://sepolia.basescan.org",conf:1}},arb:{name:"Arbitrum",coin:"ETH",color:"#1FA2FF",icon:"arbitrum-one",secs:1,test:{id:421614,name:"Arbitrum Sepolia",rpc:"https://sepolia-rollup.arbitrum.io/rpc",scan:"https://sepolia.arbiscan.io",conf:1}},rh:{name:"Robinhood Chain",coin:"ETH",color:"#A8E000",icon:"robinhood",secs:1,test:{id:46630,name:"Robinhood Chain Testnet",rpc:"https://rpc.testnet.chain.robinhood.com",scan:"https://explorer.testnet.chain.robinhood.com",conf:1}},bnb:{name:"BNB Chain",coin:"BNB",color:"#FFC21A",icon:"binance-smart-chain",secs:2,test:{id:97,name:"BNB Testnet",rpc:"https://bsc-testnet-rpc.publicnode.com",scan:"https://testnet.bscscan.com",conf:1}},avax:{name:"Avalanche",coin:"AVAX",color:"#FF3D4E",icon:"avalanche",secs:2,test:{id:43113,name:"Avalanche Fuji",rpc:"https://api.avax-test.network/ext/bc/C/rpc",scan:"https://testnet.snowtrace.io",conf:1}},sui:{name:"Sui",coin:"SUI",color:"#63C2FF",icon:"sui",secs:1}},_=Object.keys(b),Yt=_.filter(t=>b[t].test),Rn={btc:.12,eth:2.5,sol:60,base:1,bnb:4},Ya=1e3,O=1e6,Pn=1800,yt=t=>t-Math.floor(t/Ya);var L={get(t,e){try{let n=localStorage.getItem(`splyce.${t}`)??localStorage.getItem(`hawl.${t}`);return JSON.parse(n)??e}catch{return e}},set(t,e){try{localStorage.setItem(`splyce.${t}`,JSON.stringify(e))}catch{}}},a={net:L.get("net","practice"),token:L.get("token",null),server:null,serverNet:"",setup:"",page:"swap",light:L.get("light7",!1),give:"btc",want:"sol",amt:"0.05",least:"",quote:null,route:null,error:"",offer:null,prefer:null,noshow:!1,ring:null,waiting:null,busy:"",wallet:null,walletBalances:{}},Hn={},B=(t,e)=>(Hn[t]||=[]).push(e),h=(t,e)=>Hn[t]?.forEach(n=>n(e)),W=()=>document.body.dataset.view,E=()=>W()==="home"||a.net==="practice",At=t=>b[t].coin,I=t=>!E()&&b[t].test?b[t].test.name:b[t].name,Lt=()=>E()?_:Object.keys(a.server?.contracts||{}),V=t=>a.server?.prices[At(t)]||0,Y=(t,e)=>t/O*V(e),ot=(t,e)=>V(e)?t/V(e)*O:0,Ua=Object.fromEntries(Object.entries(Rn).map(([t,e])=>[t,Math.round(e*O)])),xt=()=>a.server?.me?.balances||Ua,lt=()=>a.wallet?.kind==="evm"?a.wallet.address:null,dt=t=>["done","refunded","cancelled"].includes(t.state),ue=()=>!!a.ring&&!dt(a.ring);function K(t){let e=t/O,n=e>=1e3?2:e>=10?3:e>=1?4:6;return e.toLocaleString("en-US",{maximumFractionDigits:n})}var C=(t,e)=>`${K(t)} ${b[e].coin}`;function X(t){if(t>=1e6)return`$${(t/1e6).toFixed(2)}M`;let e=t<100;return"$"+t.toLocaleString("en-US",{maximumFractionDigits:e?2:0,minimumFractionDigits:e&&t%1?2:0})}function tt(t){return t<60?`${Math.max(1,Math.round(t))} s`:t<5400?`${Math.round(t/60)} min`:`${(t/3600).toFixed(1).replace(".0","")} h`}function Fn(t){let e=Math.max(0,Math.floor(t));return e<60?`${e} s`:`${Math.floor(e/60)}:${String(e%60).padStart(2,"0")}`}function pe(t){let e=Math.max(0,(a.server?.now||Date.now()/1e3)-t);return e<60?"just now":`${tt(e)} ago`}var mt=t=>new Date(t*1e3).toLocaleTimeString([],{hour:"2-digit",minute:"2-digit"}),$t=t=>`${t.slice(0,6)}…${t.slice(-4)}`;var s=t=>document.getElementById(t),G=matchMedia("(prefers-reduced-motion: reduce)").matches,d=t=>String(t??"").replace(/[&<>"\']/g,e=>`&#${e.charCodeAt(0)};`),A=t=>`<img class="mi" src="/i/${t}.svg" alt="" width="20" height="20">`,me=t=>`<span class="path">${t.map(A).join("<i></i>")}</span>`,kt=(t,e)=>`<span class="a">${A(t)}<span><b>${b[t].coin}</b> <small>${d(e)}</small></span></span>`,Ut=\'<span class="busy" aria-hidden="true"><i></i><i></i><i></i></span>\',he=(t,e)=>`<div class="wait"><div class="sweep"></div><div><span>${t}</span><span data-since="${e}"></span></div></div>`;function Wt(){for(let t of document.querySelectorAll("[data-since]")){let e=Fn((Date.now()-Number(t.dataset.since))/1e3);t.textContent!==e&&(t.textContent=e)}}function St(t,e,n=""){return e.length?`<table><thead><tr>${t.map(([r,i=""])=>`<th class="${i}">${r}</th>`).join("")}</tr></thead><tbody>${e.join("")}</tbody></table>`:`<p class="empty">${n}</p>`}function S(t,e){let n=s(t);n&&(n.onclick=e)}var _n;function et(t){let e=s("toast");e.hidePopover(),e.showPopover(),e.textContent=t,e.classList.add("on"),clearTimeout(_n),_n=setTimeout(()=>e.classList.remove("on"),4200)}var ft=(t,e)=>navigator.clipboard.writeText(t).then(()=>et(e),()=>et("Your browser blocked the copy."));function qn(){for(let t of document.querySelectorAll("dialog"))t.addEventListener("click",e=>{(e.target===t||e.target.closest("[data-close]"))&&t.close()})}var ne=()=>scrollTo({top:0,behavior:"instant"}),ht=t=>new Promise(e=>setTimeout(e,t));var Tt=(t,e=0,n=1)=>Math.min(n,Math.max(e,t)),be=(t,e,n)=>{let o=Tt((n-t)/(e-t));return o*o*(3-2*o)},at=(t,e,n)=>Array.isArray(t)?t.map((o,r)=>at(o,e[r],n)):t+(e-t)*n,Dn=t=>t<.5?4*t**3:1-(-2*t+2)**3/2,Bn=t=>1-(1-t)**4,Yn=t=>[1,3,5].map(e=>parseInt(t.slice(e,e+2),16)/255);var Wa=820,Un=null,bt=null,Wn=({x:t,y:e,w:n,h:o,at:r,zoom:i,turn:c})=>({x:t+n/2+r[0]*o/2,y:e+o/2-r[1]*o/2,unit:i*o/2,turn:c}),jt=t=>{bt||(Un=t&&Wn(t))},oe=()=>!!bt,jn=()=>{bt=null};function ge(){if(G)return;bt={from:Un||{x:innerWidth/2,y:innerHeight*.55,unit:24,turn:[.5,0,.1]},start:0}}var ja=(t,e)=>e+Math.atan2(Math.sin(t-e),Math.cos(t-e));function we(t,e){if(!bt)return t;bt.start||=e;let n=Tt((e-bt.start)/Wa);if(n>=1)return bt=null,t;let o=Dn(n),r=Wn(t),{from:i}=bt,c=Math.exp(at(Math.log(i.unit),Math.log(r.unit),o)),{cell:l}=t,f=t.x-Math.ceil(t.x/l)*l,p=Math.max(0,innerHeight-t.y-t.h),g=t.y+t.h+Math.ceil(p/l)*l,H=innerWidth-f,q=Math.ceil(g/l)*l,M=[at(i.x,r.x,o),at(i.y,r.y,o)];return{...t,x:f,y:g-q,w:H,h:q,n:3,links:[0,1,2].map(()=>({gap:0,lit:1,done:0})),at:[(M[0]-f-H/2)/(q/2),-(M[1]-(g-q)-q/2)/(q/2)],zoom:c/(q/2),turn:i.turn.map((U,m)=>at(ja(U,r.turn[m]),r.turn[m],o)),keep:void 0,grid:0,pulse:0,reveal:2}}var zn=`#version 300 es\nlayout(location = 0) in vec2 corner;\nvoid main() { gl_Position = vec4(corner * 2. - 1., 0., 1.); }`,Kn=`#version 300 es\nprecision highp float;\n\nuniform vec2 uSize;        // size of the view, in dots\nuniform float uTime;\nuniform float uKind;       // 0 nothing, 1 links, 2 coin, 3 letters, 4 vault\nuniform float uCount;      // how many links: 2, 3 or 4\nuniform float uZoom;\nuniform float uBound;      // radius around the object worth ray marching\nuniform float uWave;       // strength of the two currents\nuniform float uPulse;      // strength of the rings that leave the object while it waits\nuniform float uEdge;\nuniform float uInvert;     // 1 when dark dots are drawn on a light page\nuniform vec2 uCenter;\nuniform vec2 uPointer;\nuniform vec4 uKeep;        // a rectangle kept free of dots, where text sits\nuniform mat3 uTurn;\nuniform vec4 uLink[4];     // x: opening, y: brightness, z: settled\nuniform vec3 uOffset[4];\nuniform sampler2D uArt;\nout vec4 result;\n\n// ---- noise\n\nfloat hash(vec2 p) {\n  p = fract(p * vec2(123.34, 456.21));\n  p += dot(p, p + 45.32);\n  return fract(p.x * p.y);\n}\nfloat noise(vec2 p) {\n  vec2 i = floor(p), f = fract(p);\n  f = f * f * (3. - 2. * f);\n  return mix(\n    mix(hash(i), hash(i + vec2(1, 0)), f.x),\n    mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);\n}\nfloat fbm(vec2 p) {\n  float a = .5, v = 0.;\n  for (int i = 0; i < 5; i++) {\n    v += a * noise(p);\n    p = mat2(1.6, 1.2, -1.2, 1.6) * p + 3.1;\n    a *= .5;\n  }\n  return v;\n}\n\n// ---- shapes, as signed distances\n\n// a rounded rectangular loop of bar, cut open by "gap" on its lower side\nfloat loopShape(vec3 p, vec2 size, float radius, float gap) {\n  vec2 q = abs(p.xy) - size + radius;\n  float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - radius;\n  vec2 s = vec2(abs(d) - .055, abs(p.z) - .055);\n  d = length(max(s, 0.)) + min(max(s.x, s.y), 0.) - .135;\n  if (gap > .002) d = max(d, -max(abs(p.x) - gap, -p.y));\n  return d;\n}\n\nconst vec2 LOOP = vec2(1.56, .93);\n\nfloat link(int i, vec3 p) {\n  p -= uOffset[i];\n  float gap = uLink[i].x;\n  if (uCount < 2.5) {              // two links, like a chain\n    return i == 0\n      ? loopShape(p + vec3(.78, 0, 0), LOOP, .6, gap)\n      : loopShape((p - vec3(.78, 0, 0)).xzy, LOOP, .6, gap);\n  }\n  if (uCount < 3.5) {              // Borromean rings: no two are linked, the three together are\n    if (i == 0) return loopShape(p, LOOP, .6, gap);\n    if (i == 1) return loopShape(p.yzx, LOOP, .6, gap);\n    return loopShape(p.zxy, LOOP, .6, gap);\n  }\n  float a = float(i) * 1.5708 + .7854;   // a closed chain of four\n  vec2 c = vec2(cos(a), sin(a)), t = vec2(-c.y, c.x);\n  p.xy -= c * 1.42;\n  vec3 q = vec3(dot(p.xy, t), dot(p.xy, c), p.z);\n  return (i == 0 || i == 2)\n    ? loopShape(q, vec2(1.5, .66), .5, gap)\n    : loopShape(q.xzy, vec2(1.5, .66), .5, gap);\n}\nfloat links(vec3 p, out int nearest) {\n  float d = 1e3;\n  nearest = 0;\n  for (int i = 0; i < 4; i++) {\n    if (i >= int(uCount + .5)) break;\n    float e = link(i, p);\n    if (e < d) { d = e; nearest = i; }\n  }\n  return d;\n}\nfloat coin(vec3 p) {\n  float r = length(p.xy);\n  vec2 s = vec2(r - 1.6, abs(p.z) - .16);\n  float d = length(max(s, 0.)) + min(max(s.x, s.y), 0.) - .04;\n  if (abs(p.z) > .1) {\n    d += smoothstep(.02, -.02, max(abs(r - 1.38) - .03, 0.) - .02) * .03;\n    vec2 u = (vec2(p.x * sign(p.z), p.y) * .5) * 1.05 + .5;\n    d += .05 * texture(uArt, vec2(u.x, 1. - u.y)).a;\n  }\n  return d;\n}\nfloat vault(vec3 p) {\n  vec3 q = abs(p) - 1.22;\n  float d = length(max(q, 0.)) + min(max(q.x, max(q.y, q.z)), 0.) - .16;\n  float r = length(p.xy);\n  d = max(d, -max(abs(r - .88) - .035, abs(p.z - 1.38) - .09));\n  d = max(d, -max(abs(max(abs(p.x), abs(p.y)) - 1.16) - .022, abs(p.z - 1.38) - .07));\n  vec2 h = vec2(r - .3, abs(p.z - 1.46) - .12);\n  float knob = length(max(h, 0.)) + min(max(h.x, h.y), 0.) - .03;\n  float a = atan(p.y, p.x);\n  vec2 b = vec2(abs(sin(a * 1.5)) * r - .055, abs(p.z - 1.52) - .045);\n  float arms = max(max(b.x, b.y), r - .66);\n  return min(d, min(knob, arms * .8));\n}\nfloat scene(vec3 p) {\n  int ignored;\n  if (uKind > 3.5) return vault(p);\n  if (uKind > 1.5) return coin(p);\n  return links(p, ignored);\n}\n\n// ---- picture\n\nfloat letters(vec2 uv) {\n  vec2 q = uv;\n  q.y += .02 * sin(q.x * 7. + uTime * .6) + .012 * sin(q.x * 17. - uTime * .9);\n  float mask = texture(uArt, vec2(q.x, 1. - q.y)).a;\n  float light = .62 + .38 * sin(q.x * 9. - uTime * .7 + q.y * 3.) * fbm(q * 5. + uTime * .1) * 1.6;\n  float mist = smoothstep(.35, .8, fbm(uv * vec2(5., 3.) + vec2(uTime * .06, -uTime * .03)));\n  return mix(mist * .3, clamp(light, .25, 1.), mask);\n}\n\n// 0 inside the rectangle where text sits, 1 away from it\nfloat clearing(vec2 p) {\n  return smoothstep(.02, .42, length(max(abs(p - uKeep.xy) - uKeep.zw, 0.)));\n}\n\n// two currents, one from each side, that meet at the link and draw an S\nfloat currents(vec2 p, float aspect) {\n  vec2 q = p - vec2(uCenter.x * .5, uCenter.y);\n  float x = q.x / aspect, ax = abs(x), side = sign(x);\n  float path = .62 * tanh(x * 1.7) + .16 * sin(x * 5. + uTime * .12);\n  float v = (q.y - path) / (.1 + .62 * smoothstep(.05, 1.1, ax));\n  float n = fbm(vec2(x * 2.6 - side * uTime * .05, v * 1.7 + side * 4.) + fbm(vec2(x * 2., q.y * 2.2) + uTime * .03) * .9);\n  float grain = fbm(vec2(x * 9. - side * uTime * .12, v * 5.));\n  float tone = smoothstep(1., .15, abs(v)) * smoothstep(.34, .8, n * .72 + grain * .42) * 1.15;\n  return tone * smoothstep(uEdge, uEdge + .42, ax) * uWave;\n}\n\nfloat ripples(float distance) {\n  float tone = 0.;\n  for (int i = 0; i < 3; i++) {\n    float age = fract(uTime * .22 + float(i) / 3.);\n    float ring = smoothstep(.42, 0., abs(distance - 1.7 - age * 5.2));\n    tone = max(tone, ring * (1. - age) * (1. - age) * smoothstep(0., .2, age));\n  }\n  return tone * uPulse * .5;\n}\n\nvoid main() {\n  vec2 uv = gl_FragCoord.xy / uSize;\n  float aspect = uSize.x / uSize.y;\n  vec2 p = (uv * 2. - 1.) * vec2(aspect, 1.);\n\n  if (uKind > 2.5 && uKind < 3.5) {\n    result = vec4(letters(uv), 0., 0., 1.);\n    return;\n  }\n\n  float tone = 0., accent = 0., depth = 0.;\n  vec2 z = (p - uCenter) / uZoom;\n  if (uWave > .01) tone = currents(p, aspect);\n  if (uPulse > .01) tone = max(tone, ripples(length(z)));\n  tone *= clearing(p);\n\n  if (uKind > .5 && dot(z, z) < uBound * uBound) {\n    vec3 from = uTurn * vec3(z * .8, 7.), along = uTurn * normalize(vec3(z * .03, -1.));\n    float t = 3.6;\n    int id = 0;\n    bool hit = false;\n    for (int i = 0; i < 64; i++) {\n      vec3 q = from + along * t;\n      float d = uKind < 1.5 ? links(q, id) : scene(q);\n      if (d < .004) { hit = true; break; }\n      t += d * .92;\n      if (t > 10.8) break;\n    }\n    if (hit) {\n      vec3 q = from + along * t;\n      vec2 k = vec2(1, -1) * .004;\n      vec3 n = normalize(\n        k.xyy * scene(q + k.xyy) + k.yyx * scene(q + k.yyx) + k.yxy * scene(q + k.yxy) + k.xxx * scene(q + k.xxx));\n      vec3 reflected = reflect(along, n) * uTurn, normal = n * uTurn;\n      // a studio of three soft boxes, seen in the metal\n      float light = .10 + .34 * smoothstep(.15, .95, reflected.y * .5 + .5);\n      light += .85 * smoothstep(.16, 0., abs(reflected.y - .42) - .1) * smoothstep(-.9, .5, .3 - reflected.x);\n      light += .55 * smoothstep(.1, 0., abs(reflected.x - .62) - .07) + .22 * max(normal.y, 0.);\n      float occlusion = clamp(scene(q + n * .2) / .2, 0., 1.) * .55 + .45 * clamp(scene(q + n * .46) / .46, 0., 1.);\n      light *= mix(.22, 1., occlusion) * mix(.38, 1.08, smoothstep(9.6, 5.2, t));\n      if (uKind < 1.5) {\n        light *= mix(.4, 1.12, uLink[id].y);\n        accent = uLink[id].z;\n        light = mix(light, .2 + light * .95, accent);\n      }\n      tone = uInvert > .5 ? clamp(1.06 - light * .98, 0., 1.) : light;\n      if (uInvert > .5 && uKind < 1.5) tone = mix(tone, .3 + tone * .62, accent) * mix(.5, 1., uLink[id].y);\n      depth = 1. - (t - 3.6) / 7.4 * .95;\n    } else {\n      tone *= smoothstep(0., 1., length(z) / uBound * 1.25 - .25);\n    }\n  }\n\n  // the pointer leaves a quiet ripple\n  float reach = length(p - uPointer);\n  tone += .16 * exp(-pow((reach - .16) * 9., 2.)) * exp(-reach * 3.) * step(-5., uPointer.x);\n  result = vec4(clamp(tone, 0., 1.), accent, depth, 1.);\n}`,Xn=`#version 300 es\nprecision highp float;\n\nuniform sampler2D uScene;\nuniform vec2 uOrigin, uSize;   // the view on screen, in device pixels\nuniform float uCell;           // size of a dot cell, in device pixels\nuniform float uReveal;         // 0 to 1, opens the picture from its center\nuniform float uLevels;         // how many sizes a dot can take\nuniform float uGrid;           // strength of the faint grid behind the picture\nuniform vec3 uInk, uAccent;\nout vec4 color;\n\nfloat bayer2(vec2 a) { a = floor(a); return fract(a.x / 2. + a.y * a.y * .75); }\nfloat bayer8(vec2 a) { return bayer2(a * .25) * .0625 + bayer2(a * .5) * .25 + bayer2(a); }\n\nfloat depthAt(ivec2 c) { return texelFetch(uScene, c, 0).b; }\n\nvoid main() {\n  vec2 q = (gl_FragCoord.xy - uOrigin) / uCell, cell = floor(q), inside = abs(fract(q) - .5);\n  ivec2 c = ivec2(cell);\n  vec4 s = texelFetch(uScene, c, 0);\n  float tone = pow(s.r, .8);\n\n  // a thin dark outline wherever one bar passes in front of another\n  float front = max(\n    max(depthAt(c + ivec2(1, 0)), depthAt(c - ivec2(1, 0))),\n    max(depthAt(c + ivec2(0, 1)), depthAt(c - ivec2(0, 1))));\n  if (front - s.b > .035) tone *= .1;\n\n  float radius = length(cell * uCell / uSize - .5) * 1.25;\n  tone *= smoothstep(radius - .25, radius, uReveal * 1.35);\n\n  float level = floor(tone * uLevels + bayer8(cell) * .999) / uLevels;\n  float alpha = level < .01 ? 0. : step(max(inside.x, inside.y), .42 * level);\n  if (uGrid > .001 && alpha < .01) {\n    vec2 e = abs(q - cell - .5) * uCell;\n    alpha = step(max(e.x, e.y), max(.5, uCell * .09)) * uGrid;\n  }\n  if (alpha < .01) discard;\n  color = vec4(mix(uInk, uAccent, s.g) * alpha, alpha);\n}`;function Gn(t,e){let n=[];for(let o=0;o<3;o++)for(let r=0;r<3;r++)n[r*3+o]=t[o]*e[r*3]+t[3+o]*e[r*3+1]+t[6+o]*e[r*3+2];return n}function Ke([t,e,n]){let{cos:o,sin:r}=Math,i=[o(e),0,-r(e),0,1,0,r(e),0,o(e)],c=[1,0,0,0,o(t),r(t),0,-r(t),o(t)],l=[o(n),r(n),0,-r(n),o(n),0,0,0,1];return Gn(Gn(i,c),l)}function Vn(t){let e=t.getContext("webgl2",{alpha:!0,premultipliedAlpha:!0,antialias:!1,powerPreference:"high-performance"});if(!e)return null;let n,o,r,i,c,l,f,p,g=!1;function H(u,w){let y=e.createShader(u);if(e.shaderSource(y,w),e.compileShader(y),!e.getShaderParameter(y,e.COMPILE_STATUS))throw new Error(e.getShaderInfoLog(y));return y}function q(u){let w=e.createProgram();if(e.attachShader(w,H(e.VERTEX_SHADER,zn)),e.attachShader(w,H(e.FRAGMENT_SHADER,u)),e.linkProgram(w),!e.getProgramParameter(w,e.LINK_STATUS))throw new Error(e.getProgramInfoLog(w));let y={},D=T=>y[T]??=e.getUniformLocation(w,T);return{program:w,at:D,set:(T,N)=>e.uniform1f(D(T),N)}}function M(){n=q(Kn),o=q(Xn),r=e.createVertexArray(),e.bindVertexArray(r),e.bindBuffer(e.ARRAY_BUFFER,e.createBuffer()),e.bufferData(e.ARRAY_BUFFER,new Float32Array([0,0,1,0,0,1,1,1]),e.STATIC_DRAW),e.enableVertexAttribArray(0),e.vertexAttribPointer(0,2,e.FLOAT,!1,0,0),i=e.createFramebuffer(),c=e.createTexture(),l=f=0,p={}}M(),t.addEventListener("webglcontextlost",u=>{u.preventDefault(),g=!0}),t.addEventListener("webglcontextrestored",()=>{M(),g=!1});function U({key:u,canvas:w}){if(p[u])return p[u];let y=p[u]=e.createTexture();return e.bindTexture(e.TEXTURE_2D,y),e.texImage2D(e.TEXTURE_2D,0,e.RGBA,e.RGBA,e.UNSIGNED_BYTE,w),e.generateMipmap(e.TEXTURE_2D),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MIN_FILTER,e.LINEAR_MIPMAP_LINEAR),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_WRAP_S,e.CLAMP_TO_EDGE),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_WRAP_T,e.CLAMP_TO_EDGE),y}function m(u,w){u<=l&&w<=f||(l=Math.max(l,u),f=Math.max(f,w),e.activeTexture(e.TEXTURE0),e.bindTexture(e.TEXTURE_2D,c),e.texImage2D(e.TEXTURE_2D,0,e.RGBA,l,f,0,e.RGBA,e.UNSIGNED_BYTE,null),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MIN_FILTER,e.NEAREST),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MAG_FILTER,e.NEAREST),e.bindFramebuffer(e.FRAMEBUFFER,i),e.framebufferTexture2D(e.FRAMEBUFFER,e.COLOR_ATTACHMENT0,e.TEXTURE_2D,c,0))}function x(u,w,y,D,T){e.bindFramebuffer(e.FRAMEBUFFER,i),e.disable(e.BLEND),e.enable(e.SCISSOR_TEST),e.scissor(0,D,w,T-D),e.viewport(0,0,w,y),e.useProgram(n.program);let N=[0,1,2,3].map($=>u.links?.[$]||{}),J=Math.max(...N.map(({off:$})=>$?Math.hypot(...$):0)),z=u.n||3;e.uniform2f(n.at("uSize"),w,y),n.set("uTime",u.time),n.set("uKind",u.kind),n.set("uCount",z),n.set("uZoom",u.zoom||.3),n.set("uBound",(z>3?3.6:2.75)+Math.max(0,J-.8)),n.set("uWave",u.wave||0),n.set("uPulse",u.pulse||0),n.set("uEdge",u.edge??.1),n.set("uInvert",u.invert?1:0),e.uniform2f(n.at("uCenter"),...u.at||[0,0]),e.uniform2f(n.at("uPointer"),...u.pointer||[-9,-9]),e.uniform4f(n.at("uKeep"),...u.keep||[9,9,0,0]),e.uniformMatrix3fv(n.at("uTurn"),!1,Ke(u.turn||[0,0,0])),e.uniform4fv(n.at("uLink"),N.flatMap(({gap:$=0,lit:F=1,done:nt=0})=>[$,F,nt,0])),e.uniform3fv(n.at("uOffset"),N.flatMap(({off:$=[0,0,0]})=>$)),e.activeTexture(e.TEXTURE1),e.bindTexture(e.TEXTURE_2D,u.art?U(u.art):null),e.uniform1i(n.at("uArt"),1),e.activeTexture(e.TEXTURE0),e.bindTexture(e.TEXTURE_2D,null),e.drawArrays(e.TRIANGLE_STRIP,0,4),e.bindFramebuffer(e.FRAMEBUFFER,null)}function R(u,w,y,D,T){let N=Math.round(u.w*T),J=Math.round(u.h*T),z=Math.max(0,y),$=Math.max(0,D),F=Math.min(t.width,y+N)-z,nt=Math.min(t.height,D+J)-$;F<1||nt<1||(e.viewport(z,$,F,nt),e.scissor(z,$,F,nt),e.enable(e.BLEND),e.blendFunc(e.ONE,e.ONE_MINUS_SRC_ALPHA),e.useProgram(o.program),e.activeTexture(e.TEXTURE0),e.bindTexture(e.TEXTURE_2D,c),e.uniform1i(o.at("uScene"),0),e.uniform2f(o.at("uOrigin"),y,D),e.uniform2f(o.at("uSize"),u.w*T,u.h*T),o.set("uCell",w),o.set("uReveal",u.reveal??1),o.set("uLevels",u.levels||3),o.set("uGrid",u.grid||0),e.uniform3fv(o.at("uInk"),u.ink||[1,1,1]),e.uniform3fv(o.at("uAccent"),u.accent||[.2,.42,1]),e.drawArrays(e.TRIANGLE_STRIP,0,4))}function j(u){if(g||!t.clientWidth)return;let w=Math.min(devicePixelRatio||1,2),y=Math.round(t.clientWidth*w),D=Math.round(t.clientHeight*w);(t.width!==y||t.height!==D)&&(t.width=y,t.height=D),e.bindFramebuffer(e.FRAMEBUFFER,null),e.disable(e.SCISSOR_TEST),e.clearColor(0,0,0,0),e.clear(e.COLOR_BUFFER_BIT),e.bindVertexArray(r);for(let T of u){let N=Math.max(2,Math.round(T.cell*w)),J=Math.ceil(T.w*w/N),z=Math.ceil(T.h*w/N);if(J<2||z<2)continue;let $=Math.round(T.x*w),F=D-Math.round((T.y+T.h)*w),nt=Math.max(0,Math.floor(-F/N)),vt=Math.min(z,Math.ceil((D-F)/N));vt<=nt||(m(J,z),x(T,J,z,nt,vt),R(T,N,$,F,w))}e.disable(e.SCISSOR_TEST)}return{draw:j}}var Nt=[.96,.965,.98],ae=[.03,.03,.035],zt=Yn("#3D70FF"),za=30,Ka=performance.now(),Zn={},Qe=(t,e)=>{Zn[t]=e},P={x:0,y:0,targetX:0,targetY:0,left:-1e4,top:-1e4},Ve=null,Ze=0,Xe=0,Ge=!1;var st=(t,e,n,o)=>G?e:t+(e-t)*(1-Math.exp(-n/o));function Z(){!Ze&&!document.hidden&&(Ze=requestAnimationFrame(Xa))}function Xa(t){if(Ze=0,!G&&t-Xe<za)return Z();let e=Math.min(80,t-Xe);Xe=t,P.x=st(P.x,P.targetX,e,350),P.y=st(P.y,P.targetY,e,350);let n=G?14:(t-Ka)/1e3+8,{views:o,alive:r}=Zn[W()]({time:n,dt:e,now:t});Ve&&(o.length||Ge)&&Ve.draw(o),Ge=o.length>0,!G&&(Ge||r)&&Z()}var Q=t=>t.getBoundingClientRect(),gt=t=>t.bottom>0&&t.top<innerHeight&&t.width>4&&t.height>4,Ga=()=>innerWidth<760?4:5;function Ot(t,e){let n=t.height/2;return{x:t.left,y:t.top,w:t.width,h:t.height,cell:Ga(),time:e,pointer:[(P.left-t.left-t.width/2)/n,-(P.top-t.top-n)/n]}}function ve(t,e,n,o,r){let i=t.height/2,c=(p,g)=>[(p-t.left-t.width/2)/i,-(g-t.top-i)/i],l=c(e,n),f=c(o,r);return[(l[0]+f[0])/2,(l[1]+f[1])/2,(f[0]-l[0])/2,(l[1]-f[1])/2]}function Qn(){try{Ve=Vn(s("gl"))}catch(t){console.warn("The background animation could not start.",t)}G||addEventListener("pointermove",t=>{P.targetX=t.clientX/innerWidth*2-1,P.targetY=t.clientY/innerHeight*2-1,P.left=t.clientX,P.top=t.clientY},{passive:!0}),new ResizeObserver(Z).observe(document.body),addEventListener("scroll",Z,{passive:!0}),addEventListener("resize",Z)}var Va=4001;async function rt(t,e){if(!a.busy){a.busy=t,h("card");try{await e()}catch(n){let o=n.code===Va;et(o?"You declined in your wallet. Nothing was sent.":n.message||"Something failed. Try again."),n.status===409&&!a.ring&&(a.quote=null)}a.busy="",h("card"),h("quote"),h("refresh")}}function*Za(t){let e=2166136261;for(let n of t)e=Math.imul(e^n.charCodeAt(0),16777619);for(;;)e=Math.imul(e^e>>>15,2246822507),e=Math.imul(e^e>>>13,3266489909),e^=e>>>16,yield(e>>>0)/2**32}function It(t){let e=Za(t),n="";for(let o=1;o<7;o++)for(let r=1;r<8/2;r++){let i=e.next().value;if(i<.42)continue;let c=i>.72?.44:.26;for(let l of[r+.5,8-r-.5])n+=`M${(l-c).toFixed(2)} ${(o+.5-c).toFixed(2)}h${2*c}v${2*c}h-${2*c}z`}return`<svg class="av" viewBox="0 0 8 8" aria-hidden="true"><path fill="currentColor" d="${n}"/></svg>`}var re=t=>[...new Uint8Array(t)].map(e=>e.toString(16).padStart(2,"0")).join(""),Je=t=>new Uint8Array((t.match(/../g)||[]).map(e=>parseInt(e,16))),tn=async t=>re(await crypto.subtle.digest("SHA-256",t)),Jn=t=>re(crypto.getRandomValues(new Uint8Array(t)));async function k(t,e,{net:n=a.net}={}){let o={};e&&(o["content-type"]="application/json"),a.token&&(o.authorization=`Bearer ${a.token}`);let r=await fetch(`/api/${t}`,{method:e?"POST":"GET",headers:o,body:e&&JSON.stringify({net:n,...e})}),i=await r.json().catch(()=>({error:"The server did not answer. Try again."}));if(r.ok)return i;i.setup&&(a.setup=i.error);let c=new Error(i.error||"Something failed. Try again.");throw c.status=r.status,c}function ie(t){a.token=t,L.set("token",t)}async function ye(){a.token&&a.server&&!a.server.me&&ie(null),a.token||ie((await k("account",{})).token)}var wt=new Map,to=t=>/^data:image\\//.test(t||"")?t:"";function en(t,e){wt.has(t.id)||(wt.set(t.id,t),e())}function Qa(t){addEventListener("eip6963:announceProvider",({detail:e})=>{if(!e?.info||!e.provider)return;let{rdns:n,name:o,icon:r}=e.info;en({id:`evm:${n}`,kind:"evm",name:String(o),icon:to(r),provider:e.provider},t)}),dispatchEvent(new Event("eip6963:requestProvider")),setTimeout(()=>{[...wt.values()].some(n=>n.kind==="evm")||!window.ethereum||en({id:"evm:injected",kind:"evm",name:"Browser wallet",icon:"",provider:window.ethereum},t)},300)}function Ja(t){let n=Object.freeze({register:(...o)=>{for(let r of o)r.chains?.some(c=>c.startsWith("solana:"))&&r.features?.["standard:connect"]&&r.features["solana:signMessage"]&&en({id:`solana:${r.name}`,kind:"solana",name:r.name,icon:to(r.icon),provider:r},t);return()=>{}}});addEventListener("wallet-standard:register-wallet",({detail:o})=>o(n)),dispatchEvent(new CustomEvent("wallet-standard:app-ready",{detail:n}))}function eo(t){Qa(t),Ja(t)}var Kt=null,xe=null,oo=()=>Kt;async function tr(t,e){if(t.kind==="evm"){let o=e?"eth_accounts":"eth_requestAccounts",[r]=await t.provider.request({method:o});return r?.toLowerCase()}let{accounts:n}=await t.provider.features["standard:connect"].connect({silent:e});return xe=n[0]||null,xe?.address}function ao(t,e){Kt=t.provider,a.wallet={id:t.id,kind:t.kind,name:t.name,icon:t.icon,address:e},L.set("wallet",t.id),h("wallet"),on()}function er(t){t.provider.on?.("accountsChanged",([e])=>{a.wallet?.id===t.id&&(e?ao(t,e.toLowerCase()):$e())})}var no=new Set;async function nn(t,{silent:e=!1}={}){let n=wt.get(t),o=await tr(n,e);if(!o){if(e)return;throw new Error("The wallet did not share an address.")}ao(n,o),n.kind==="evm"&&!no.has(t)&&(no.add(t),er(n))}function $e(){a.wallet?.kind==="solana"&&Kt.features["standard:disconnect"]?.disconnect().catch(()=>{}),Kt=null,xe=null,a.wallet=null,a.walletBalances={},L.set("wallet",null),h("wallet")}async function nr(t){let e=new TextEncoder().encode(t);if(a.wallet.kind==="evm")return Kt.request({method:"personal_sign",params:[`0x${re(e)}`,a.wallet.address]});let[{signature:n}]=await Kt.features["solana:signMessage"].signMessage({account:xe,message:e});return re(n)}async function ro(){let{kind:t,address:e}=a.wallet,{nonce:n,message:o}=await k("wallet/challenge",{kind:t,address:e}),r=await nr(o),{token:i,name:c,restored:l}=await k("wallet/verify",{nonce:n,signature:r});return i&&ie(i),{name:c,restored:l}}async function io(){await k("session/end",{}).catch(()=>{}),ie(null)}var so=()=>!!a.server?.me?.wallets.some(({addr:t})=>t===a.wallet?.address);async function on(){let t=lt();if(t)try{let{balances:e}=await k(`wallet/balances?address=${t}`);if(lt()!==t)return;a.walletBalances=e,h("balances")}catch{}}function co(t){let e=L.get("wallet",null),n=!1;eo(()=>{e&&!n&&wt.has(e)&&(n=!0,nn(e,{silent:!0}).catch(()=>{})),t()})}var lo={evm:"Ethereum",solana:"Solana"},or=()=>matchMedia("(pointer: coarse)").matches;function ar(){let t=`${location.origin}/app`;return[["MetaMask","Ethereum",`https://link.metamask.io/dapp/${location.host}/app`],["Phantom","Solana and Ethereum",`https://phantom.app/ul/browse/${encodeURIComponent(t)}?ref=${encodeURIComponent(location.origin)}`]]}var rr=[["MetaMask","Ethereum","https://metamask.io/download/"],["Phantom","Solana and Ethereum","https://phantom.com/download"]],ir=([t,e,n],o)=>`<a href="${n}" target="_blank" rel="noopener">${It(t)}<span><b>${t}</b> <small>${e}</small></span><small>${o}</small></a>`;function sr(){let t=\'<div class="wd" style="padding-bottom:8px"><p>Optional in practice mode. A wallet lets you swap on testnet, and keeps your practice account when you change device.</p></div>\';if(wt.size){let r=[...wt.values()].map(i=>`<button data-w="${d(i.id)}">${i.icon?`<img src="${d(i.icon)}" alt="">`:It(i.name)}<span><b>${d(i.name)}</b></span><small>${lo[i.kind]}</small></button>`);return`${t}<div class="wl">${r.join("")}</div>`}let e=or(),n=e?ar():rr;return`${t}<div class="wd" style="padding-block:0"><p>${e?"Open Splyce inside your wallet app:":"No wallet found in this browser. Install one, then reload this page:"}</p></div><div class="wl">${n.map(r=>ir(r,e?"Open":"Install")).join("")}</div>`}function cr(){if(a.wallet.kind!=="evm")return\'<p style="margin-top:14px">Solana has no lock program yet, so this wallet can sign you in but not swap on testnet.</p>\';let t=Object.entries(a.walletBalances).map(([e,n])=>`<div><dt>${A(e)}${d(a.net==="testnet"?I(e):`${I(e)} testnet`)}</dt><dd>${n===null?"No answer":K(n)}</dd></div>`);return t.length?`<dl class="facts">${t.join("")}</dl>`:""}function lr(){let t=a.server?.me?.name;return so()?`<p>Practice account <b style="color:var(--fg)">${d(t)}</b> is saved to this wallet. Sign in with it on any device to find your balances and swaps.</p>\n      <div class="pair act2"><button class="btn o" id="wal-out">Sign out</button><button class="btn o" id="wal-off">Disconnect</button></div>`:`<p>Sign a free message to save your practice account to this wallet, or to open the one it already has. No transaction is sent.</p>\n    <div class="pair act2"><button class="btn" id="wal-in"${a.busy?" disabled":""}>${a.busy?d(a.busy):"Sign in"}</button><button class="btn o" id="wal-off">Disconnect</button></div>`}function dr(){let{name:t,kind:e,address:n}=a.wallet;return`<div class="wd"><div class="wid">${It(n)}<span><b>${d($t(n))}</b><small>${d(t)}, ${lo[e]}</small></span><button class="btn o s" id="wal-copy">Copy</button></div>\n    ${lr()}${cr()}</div>`}function Rt(){if(s("wal").open){s("wal-h").textContent=a.wallet?"Your wallet":"Connect a wallet",s("wal-b").innerHTML=a.wallet?dr():sr();for(let t of s("wal-b").querySelectorAll("[data-w]"))t.onclick=()=>nn(t.dataset.w).catch(e=>et(e.code===4001?"You declined in your wallet.":"The wallet was not connected."));S("wal-copy",()=>ft(a.wallet.address,"Address copied.")),S("wal-off",$e),S("wal-in",()=>rt("Sign in your wallet",async()=>{let{name:t,restored:e}=await ro();et(e?`Welcome back, ${t}.`:`${t} is now saved to this wallet.`),h("account")})),S("wal-out",async()=>{await io(),$e(),s("wal").close(),et("Signed out. Sign in with the same wallet to come back."),h("account")})}}function ke(){s("wal").open||s("wal").showModal(),Rt()}function se(){let{wallet:t}=a;s("who").innerHTML=t?`${It(t.address)}${d($t(t.address))}`:\'<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M3 5h12v9H3zM3 5l9-2v2M12 9.5h3"/></svg>Connect wallet\',s("who").setAttribute("aria-label",t?`Wallet ${$t(t.address)}`:"Connect wallet")}function Se(t){let e=[];for(let n=0;n<256;n++){let r=parseInt(t[n>>2],16)>>3-n%4&1,i=n%16*10,c=Math.floor(n/16)*10;e.push(r?`<path d="M${i+.8} ${c+.8}h8.4v8.4h-8.4z"/>`:`<path d="M${i+4} ${c+4}h2v2h-2z" opacity=".45"/>`)}return`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160" fill="currentColor">${e.join("")}</svg>`}function Te(t){let e=t.sample?\'<span style="color:var(--mute)">Sample</span>\':"<span>Settled</span>",n=[["Swap",d(t.id.slice(0,12))],["Value",X(Math.round(t.usd))],["Settled in",tt(t.done-t.t0)]],o=t.legs.map(i=>`<tr><td><b>${C(i.amt,i.chain)}</b></td><td class="h">${d(i.name)}</td><td class="h">${d(i.to)}</td><td><span class="a" style="justify-content:flex-end">${d(b[i.chain].name)}${A(i.chain)}</span></td></tr>`),r=t.secret?`<div><span>Secret that opened them</span><code>${d(t.secret)}</code></div>`:"";return`<div class="rcpt">\n    <div class="t"><svg aria-hidden="true"><use href="#mark"/></svg>Settlement receipt${e}</div>\n    <div class="b">\n      <dl>${n.map(([i,c])=>`<div><dt>${i}</dt><dd>${c}</dd></div>`).join("")}</dl>\n      <table>\n        <thead><tr><th>Payment</th><th class="h">From</th><th class="h">To</th><th>Network</th></tr></thead>\n        <tbody>${o.join("")}</tbody>\n      </table>\n      <div class="hx">${Se(t.hash)}<div>\n        <div><span>Hash shared by every lock</span><code>${d(t.hash)}</code></div>${r}\n      </div></div>\n    </div>\n  </div>`}async function Ee(t){let e=t;t.secret||(e=await k(`ring/${t.id}`).catch(()=>t)),s("rcd-b").innerHTML=Te(e),s("rcd-d").href=`/receipt/${e.id}.svg`,s("rcd-d").download=`splyce-receipt-${e.id.slice(0,8)}.svg`,s("rcd").showModal()}var fr={locking:"In progress",ready:"Ready to collect",claiming:"Collecting",done:"Settled",refunding:"Refund pending",refunded:"Refunded",cancelled:"Cancelled"},ur=[["Swap"],["You gave","r"],["You received","r"],["Route","hide"],["Status","hide"],["Started","hide"],[""]],fo="";function pr(t){let e=t.legs[t.you],n=t.legs[(t.you+t.n-1)%t.n],o=!dt(t),r=t.state==="done",i=r?C(yt(n.amt),n.chain):"–",c=r?`<button class="btn o s" data-rc="${t.id}">Receipt</button> `:"",l=r?"ok":o?"on":"";return`<tr><td>${t.id.slice(0,8)}</td><td class="r"><b>${C(e.amt,e.chain)}</b></td><td class="r"><b>${i}</b></td><td class="hide">${me(t.legs.map(f=>f.chain))}</td><td class="hide"><span class="st ${l}">${fr[t.state]}</span></td><td class="hide mute">${pe(t.t0)}</td><td>${c}<button class="btn ${o?"":"o "}s${r?" hide":""}" data-open="${t.id}">${o?"Open":"View"}</button></td></tr>`}function uo(){let t=St(ur,(a.server.me?.rings||[]).map(pr),"No swap yet. Every swap you make is listed here with its receipt.");if(t===fo)return;s("hist").innerHTML=fo=t;let e=n=>a.server.me.rings.find(o=>o.id===n);for(let n of s("hist").querySelectorAll("[data-open]"))n.onclick=()=>h("open",e(n.dataset.open));for(let n of s("hist").querySelectorAll("[data-rc]"))n.onclick=()=>Ee(e(n.dataset.rc))}var po="";function mr(){let t=xt(),e=r=>Y(t[r]||0,r),n=_.reduce((r,i)=>r+e(i),0),o=[..._].sort((r,i)=>e(i)-e(r));return s("bl-t").textContent=a.server.me?`Practice balances of ${a.server.me.name}`:"Practice balances",s("bl-s").textContent=X(Math.round(n)),s("alo").hidden=!n,s("alo").innerHTML=o.filter(r=>t[r]>0).map((r,i)=>`<i style="width:${e(r)/n*100}%;--o:${Math.max(.28,1-i*.16)}"></i>`).join(""),St([["Asset"],["Balance","r"],["Value","r"],["Share","r hide"],[""]],o.map(r=>{let i=n?(e(r)/n*100).toFixed(1):0,c=t[r]>0?`<button class="btn o s" data-g="${r}">Swap</button>`:"";return`<tr><td>${kt(r,I(r))}</td><td class="r"><b>${K(t[r]||0)}</b></td><td class="r mute">${X(e(r))}</td><td class="r hide mute">${i}%</td><td>${c}</td></tr>`}))}function hr(){return s("bl-t").textContent="Lock contracts",s("bl-s").textContent="",s("alo").hidden=!0,St([["Network"],["Contract"],["In your wallet","r"],["Status","r"]],Yt.map(t=>{let e=a.server.contracts[t],n=a.walletBalances[t],o=e?`<a href="${b[t].test.scan}/address/${d(e)}" target="_blank" rel="noopener">${d($t(e))}</a>`:\'<span class="mute">None</span>\';return`<tr><td>${kt(t,I(t))}</td><td>${o}</td><td class="r">${n==null?\'<span class="mute">–</span>\':`<b>${K(n)}</b>`}</td><td>${e?"Open":"Not deployed"}</td></tr>`}))}function Me(){let t=E()?mr():hr();if(t!==po){s("bal").innerHTML=po=t;for(let e of s("bal").querySelectorAll("[data-g]")){let n=e.dataset.g;e.onclick=()=>h("order",{give:n,want:n===a.want?a.give:a.want,sameValue:!0})}}}var br=20,gr=20,an=10,Ae=!1,mo={};function rn(t,e){return mo[t]===e?!1:(s(t).innerHTML=mo[t]=e,!0)}var Pt=t=>Y(t.left,t.give);function wr(t){let e=E()?xt()[t.want]||0:1/0,n=ot(Pt(t),t.want),o=e>0?Math.min(e,n):n;h("order",{give:t.want,want:t.give,amt:String(Math.floor(o)/O),prefer:t.id,route:t.id})}function vr(t,e){let n=Pt(t),o=t.mine?"You":d(t.name),r=t.mine?"":`<button class="btn o s" data-o="${t.id}">Take</button>`;return`<tr><td>${kt(t.give,I(t.give))}</td><td class="r"><b>${K(t.left)}</b></td><td class="r hide dp" style="--d:${(n/e*100).toFixed(0)}"><span>${X(n)}</span></td><td>${kt(t.want,I(t.want))}</td><td class="hide">${o}${t.bot?" <small>bot</small>":""}</td><td class="hide h2 mute">${pe(t.at)}</td><td>${r}</td></tr>`}function sn(){let t=E()?gr:0,e=a.server.offers.filter(i=>Pt(i)>=t);Ae&&e.sort((i,c)=>Pt(c)-Pt(i));let n=Math.max(1,...e.map(Pt)),o=St([["Gives"],["Amount","r"],["Value","r hide"],["Wants"],["Maker","hide"],["Posted","hide h2"],[""]],e.slice(0,an).map(i=>vr(i,n)),"The book is empty. Post the first offer from the swap page."),r=e.length>an?\'<div style="padding:12px 18px;border-top:1px solid var(--line)"><button class="btn o s" id="more">Show more</button></div>\':"";if(rn("grid",o+r)){S("more",()=>{an+=br,sn()});for(let i of s("grid").querySelectorAll("[data-o]"))i.onclick=()=>wr(a.server.offers.find(c=>c.id===i.dataset.o))}}function yr(){let e=(a.server.me?.offers||[]).map(o=>{let r=o.match?`${o.match.n===2?"Direct match":`Loop of ${o.match.n}`} found`:\'<span class="mute">Looking for someone</span>\';return`<tr><td>${kt(o.give,I(o.give))}</td><td class="r"><b>${K(o.left)}</b></td><td>${kt(o.want,I(o.want))}</td><td class="hide">${r}</td><td><button class="btn ${o.match?"":"o "}s" data-w="${o.id}">${o.match?"Open":"Follow"}</button> <button class="btn o s hide" data-x="${o.id}">Cancel</button></td></tr>`}),n=St([["Gives"],["Amount","r"],["Wants"],["Status","hide"],[""]],e,"No open offer. Post one from the swap page, and it stays live while this tab is open.");if(rn("mine",n)){for(let o of s("mine").querySelectorAll("[data-w]"))o.onclick=()=>h("watch",o.dataset.w);for(let o of s("mine").querySelectorAll("[data-x]"))o.onclick=async()=>{try{await k("offer/cancel",{id:o.dataset.x}),et("Offer cancelled.")}catch(r){et(r.message)}h("refresh")}}}var ho="Each square is a pair, sized by the value on offer. Press one to trade against it.",Ce=t=>`${b[t].coin} on ${b[t].name}`;function xr(){let t=E()?_:Yt,e={};for(let i of a.server.offers){if(i.mine)continue;let c=e[`${i.give},${i.want}`]??={value:0,count:0};c.value+=Pt(i),c.count++}let n=Math.max(1,...Object.values(e).map(i=>i.value)),o=(i,c)=>{if(i===c)return"<span></span>";let l=e[`${i},${c}`],f=l?(.22+.66*Math.sqrt(l.value/n)).toFixed(2):.1,p=`${Ce(i)} for ${Ce(c)}, ${l?`${l.count} open`:"none"}`;return`<button class="${l?"":"z"}" style="--r:${f}" data-m="${i},${c}" aria-pressed="${a.want===i&&a.give===c}" aria-label="${d(p)}"></button>`},r=`<span></span>${t.map(A).join("")}`+t.map(i=>A(i)+t.map(c=>o(i,c)).join("")).join("");if(s("mx").style.gridTemplateColumns=`24px repeat(${t.length},1fr)`,!!rn("mx",r)){s("mx-c").textContent=ho;for(let i of s("mx").querySelectorAll("button")){let[c,l]=i.dataset.m.split(","),f=e[i.dataset.m],p=f?`${f.count} open, ${X(Math.round(f.value))}`:"no direct offer, a loop may still close";i.onpointerenter=i.onfocus=()=>{s("mx-c").textContent=`${Ce(c)} for ${Ce(l)}: ${p}`},i.onpointerleave=()=>{s("mx-c").textContent=ho},i.onclick=()=>h("order",{give:l,want:c,sameValue:!0})}}}function bo(){xr(),sn(),yr()}function go(){s("f-sort").onclick=()=>{Ae=!Ae,s("f-sort").textContent=Ae?"Largest first":"Newest first",sn()}}var Le={2:[[-.9,0,0],[.9,0,0]],3:[[-1,.5,.3],[.9,.7,-.4],[.2,-1.1,.4]],4:[[.7,.7,0],[-.7,.7,0],[-.7,-.7,0],[.7,-.7,0]]},Ht=[0,0,0],$r={2:[[[-2.2,0,0],[.7,0,0]],[[-.7,0,0],[2.2,0,0]]],3:[[[-1.5,0,0],[1.5,0,0]],[[0,-1.5,0],[0,1.5,0]],[[0,0,-1.5],[0,0,1.5]]],4:[0,1,2,3].map(t=>{let e=t*Math.PI/2+Math.PI/4,n=[Math.cos(e)*1.9,Math.sin(e)*1.9,0];return[n,n]})},kr={2:"LR",3:"LRL",4:"RLLR"},Sr={2:2.45,3:1.85,4:2.25},Tr=560;function Xt(t){let e=3,n="",o=0,r=null,i=[0,1,2,3].map(()=>({gap:.34,lit:.4,done:0,off:[0,0,0]})),c,l=[];if(t){t.insertAdjacentHTML("afterbegin",\'<svg class="ln" aria-hidden="true"></svg>\'),c=t.querySelector(".ln");for(let m=0;m<4;m++){let x=document.createElement("div");x.className="tag",x.hidden=!0,t.append(x),l.push({element:x,html:"",width:0,height:0})}}function f(m,x,R,j){j!==n&&(n=j,e=m,o=0),o=st(o,1,R,420),x.forEach((u,w)=>{let y=i[w];y.gap=st(y.gap,u.gap,R,260),y.lit=st(y.lit,u.lit,R,260),y.done=st(y.done,u.done||0,R,260),y.off=at(y.off,u.off||Ht,G?1:1-Math.exp(-R/480))})}function p(m){for(let x of i)Object.assign(x,{done:0,off:[...Ht]},m)}function g(m,x,R=[0,.06],j=.74){let w=Math.min(m.width*j,m.height*.84)/m.height/Sr[e]*(.9+.1*o),y=e===4?[.62+P.y*.1,.42+Math.sin(x*.22)*.16+P.x*.14,.06]:[.56+Math.sin(x*.17)*.1+P.y*.1,.66+Math.sin(x*.23)*.22+P.x*.16,.08];return r={matrix:Ke(y),zoom:w,at:R},{...Ot(m,x),kind:1,n:e,zoom:w,at:R,turn:y,links:i.slice(0,e),reveal:.25+.9*o}}function H([m,x,R],j){let{matrix:u,zoom:w,at:y}=r,D=j.height/2;return[j.width/2+(y[0]+(u[0]*m+u[1]*x+u[2]*R)*w)*D,D-(y[1]+(u[3]*m+u[4]*x+u[5]*R)*w)*D]}function q(m,x){m.html!==x.html&&(m.element.innerHTML=m.html=x.html,m.width=0),m.element.className=`tag ${x.className||""}`,m.element.hidden=!1,m.width||(m.width=m.element.offsetWidth,m.height=m.element.offsetHeight)}function M(m,x,R=0){let j=m.width<Tr,u=m.height-14-R,w=[];l.forEach((T,N)=>{if(!x[N]||!r){T.element.hidden=!0;return}q(T,x[N]);let J=kr[e][N],[z,$]=$r[e][N].map(nt=>H(nt.map((vt,te)=>vt+i[N].off[te]),m)),F=J==="L"==z[0]<$[0]?z:$;w.push({tag:T,side:J,anchor:F,y:Tt(F[1]-T.height/2,14,u-T.height)})});let y="",D="";for(let T of"LR"){let N=w.filter($=>$.side===T).sort(($,F)=>$.y-F.y);N.forEach(($,F)=>{j?$.y=F?m.height-R-$.tag.height-10:12:F&&($.y=Math.max($.y,N[F-1].y+$.tag.height+10))});let J=N.at(-1),z=J?J.y+J.tag.height-u:0;if(z>0)for(let $ of N)$.y-=z;for(let{tag:$,anchor:F,y:nt}of N){let vt=T==="L",te=vt?16:m.width-16-$.width,ee=vt?te+$.width:te,Da=vt?Math.max(ee+8,Math.min(F[0]-26,ee+34)):Math.min(ee-8,Math.max(F[0]+26,ee-34)),[On,In]=F.map(Ba=>Ba.toFixed(1));$.element.style.transform=`translate(${te.toFixed(1)}px,${nt.toFixed(1)}px)`,y+=`M${ee.toFixed(1)} ${(nt+$.height/2).toFixed(1)}H${Da.toFixed(1)}L${On} ${In}`,D+=`<circle cx="${On}" cy="${In}" r="3"/>`}}c.innerHTML=`<path d="${y}"/>${D}`}return{step:f,snap:p,picture:g,label:M,remeasure:()=>l.forEach(m=>m.width=0)}}var Er=[0,0,0,0],Mr=["refunded","refunding","cancelled"],Gt,ut=null,cn=0;function wo(){Gt=Xt(s("stage"))}var vo=()=>Gt.remeasure(),Ne=()=>Gt.snap({gap:0,lit:1});function Cr(t,e){let n={locked:"Locked",claimed:"Settled",refunded:"Refunded"};return n[t.state]?n[t.state]:e?.you?"You pay":e?.gone?e.name:`${d(e?.name||"")} pays`}function Ar({steps:t=Er}){let e=a.ring?.state,n=Mr.includes(e),o=e==="cancelled"?"Cancelled":n?"Refunded":"Locked";s("flow").innerHTML=["Matched",o,"Collected","Settled"].map((r,i)=>{let c=n&&i>0?+(i===1&&e!=="refunding"):t[i];return`<li class="${t[i]>=1||n&&i===1?"on":""}${e==="done"?" ok":""}" style="--v:${c}">${r}</li>`}).join("")}function Ft(t){ut={...t,labels:t.legs.map((n,o)=>({html:`${A(n.chain)}<b>${C(n.amt,n.chain)}</b><span>${Cr(n,t.people[o])}</span>`,className:n.state}))},Ar(t),s("mid-b").textContent=t.title,s("mid-p").textContent=t.text;let e=t.legs.length;s("ins-s").textContent=a.ring?`Swap ${a.ring.id.slice(0,8)}`:`${e} payments, ${e} chains`,Z()}function Lr(t,e,n,o){let r=t.state==="locked"||t.state==="claimed",i={gap:r?0:.5,lit:r?1:a.ring?.28:.78,done:t.state==="claimed"?1:0,off:["refunded","cancelled"].includes(a.ring?.state)?Le[n][e]:Ht};if(oe())return{gap:0,lit:1,done:0,off:Ht};if(e===ut.active){let c=.5+.5*Math.sin(o*2.6);i.gap=at(.5,.2,c),i.lit=at(.3,.85,c)}return ut.search&&e>0&&(i.lit=.2+.14*Math.sin(o*1.7),i.off=[.75+.5*Math.sin(o*.62),.5*Math.sin(o*.93),.45*Math.cos(o*.71)]),i}function Nr(t){let e=Q(s("mid-b").parentElement);return ve(t,e.left-30,e.top,e.right,e.bottom+30)}function yo({time:t,dt:e,now:n}){let o=Q(s("stage")),r=a.page!=="swap"||!gt(o);if(r&&jn(),r||!ut)return jt(null),{views:[]};let i=ut.legs.length,c=oe();Gt.step(i,ut.legs.map((p,g)=>Lr(p,g,i,t)),e,ut.legs.map(p=>p.chain).join()+a.net),cn=st(cn,ut.search||ut.active>=0?1:0,e,600);let l=o.width<560,f={...Gt.picture(o,t,[0,.1],l?.6:.52),ink:a.light?ae:Nt,accent:zt,invert:a.light,grid:a.light?.1:.13,pulse:cn,keep:Nr(o)};return Gt.label(o,c?[]:ut.labels,l?86:0),jt(f),{views:[we(f,n)]}}function Vt(t,e,n,o){let r=E()?xt():a.walletBalances;s("pick-h").textContent=t,s("pick-g").innerHTML=o.map(i=>{let c=E()||r[i]!==void 0?K(r[i]||0):"";return`<button data-k="${i}" aria-pressed="${i===e}">${A(i)}<span><b>${b[i].coin}</b><small>${d(I(i))}</small></span><small>${c}</small></button>`}).join("");for(let i of s("pick-g").children)i.onclick=()=>{s("pick").close(),n(i.dataset.k)};s("pick").showModal()}var Oe={FEE_DIVISOR:"0x9e93ad8e",MAX_TIME:"0x26949984",claim:"0x84cc9dfb",collect:"0xe5225381",feeTo:"0x017e7e58",fees:"0x9af1d35a",lock:"0x79d801de",locks:"0xed5e8437",refund:"0x7249fbb6"};var Ir=4902,Ie=t=>t.replace(/^0x/,"").padStart(64,"0"),Rr=t=>`0x${(BigInt(t)*10n**12n).toString(16)}`;async function Pr(t,e){let{coin:n,test:o}=b[e],r=`0x${o.id.toString(16)}`;try{await t.request({method:"wallet_switchEthereumChain",params:[{chainId:r}]})}catch(i){if((i.data?.originalError?.code??i.code)!==Ir)throw i;await t.request({method:"wallet_addEthereumChain",params:[{chainId:r,chainName:o.name,rpcUrls:[o.rpc],blockExplorerUrls:[o.scan],nativeCurrency:{name:n,symbol:n,decimals:18}}]})}}async function ln(t,e,n,o=0){let r=oo(),i=lt();if(!r||!i)throw new Error("Connect an Ethereum wallet first.");return await Pr(r,t),r.request({method:"eth_sendTransaction",params:[{from:i,to:e,data:n,value:Rr(o)}]})}var xo=(t,e,n)=>ln(n.chain,t,Oe.lock+e.id.padEnd(64,"0")+e.hash+Ie(n.to_addr)+Ie(n.deadline.toString(16)),n.amt),$o=(t,e,n)=>ln(e.chain,t,Oe.claim+Ie(e.lock_id)+n),ko=(t,e)=>ln(e.chain,t,Oe.refund+Ie(e.lock_id));var Hr={practice:650,testnet:4e3},Fr=5,_r=40,To=document.title,fn,qr=0,ce={},dn={key:"",since:0};async function un(t,e){await ye();let n=Jn(32),o=await tn(Je(n)),r={...L.get("secrets",{}),[o]:n};L.set("secrets",Object.fromEntries(Object.entries(r).slice(-_r)));let i=await k("ring",{give:a.give,want:a.want,amt:Number(a.amt),min:e,key:t.key,hash:o,noshow:a.noshow,addr:lt(),offer:a.offer});a.noshow=!1,Pe(i)}var Eo=(t,e)=>rt("Starting",()=>un(t,e));function Pe(t){a.ring=t,L.set("ring",t.id),ce={},Mo()}function Mo(){clearTimeout(fn),a.ring&&(Fe(),!dt(a.ring)&&(fn=setTimeout(async()=>{try{let{id:t,state:e,net:n}=a.ring,r=n==="testnet"&&e!=="locking"&&++qr%Fr===0?await k("ring/sync",{ring:t}):await k(`ring/${t}`);a.ring?.id===r.id&&(a.ring=r),dt(r)&&h("refresh")}catch{}Mo()},Hr[a.ring.net])))}var He=()=>clearTimeout(fn);function Qt(){He(),a.ring=null,a.prefer=null,a.offer=null,L.set("ring",null),document.title=To}async function Co(){let t=L.get("ring",null);if(!t||!a.server.me)return!1;try{let e=await k(`ring/${t}`);return e.you<0||e.net!==a.net||dt(e)?!1:(Pe(e),!0)}catch{return!1}}function Dr(t){let e=t.net==="testnet",n=t.legs[t.you],o=t.legs[(t.you+t.n-1)%t.n],r=t.legs.find(c=>c.state==="wait"),i={ring:t,live:e,mine:n,incoming:o,received:yt(o.amt),next:r,missing:["refunded","refunding"].includes(t.state)?r:null,yourTurn:t.state==="locking"&&r===n};return Object.assign(i,Br[t.state](i))}var Zt=({mine:t})=>C(t.amt,t.chain),Re=({received:t,incoming:e})=>C(t,e.chain),Br={locking(t){let{ring:e,mine:n,next:o,yourTurn:r,live:i}=t;if(r)return{title:"Review and lock",text:`You give <b>${Zt(t)}</b> and receive <b>${Re(t)}</b>.`,actions:[["lock",`Lock ${Zt(t)}`],...e.you?[]:[["cancel","Cancel","o"]]]};if(!o)return{title:"Everyone has locked",text:"One moment."};let c=`${d(o.name)} to lock on ${d(I(o.chain))}`;if(o.i<e.you)return{title:"You are next",text:"They lock before you do. You will be asked right after.",waitFor:c};let l=i?e.t0+(o.i+1)*Pn:e.expire,f=i?"back after your deadline":"back";return{title:"Your coins are locked",text:`If someone is still missing at ${mt(l)}, your ${C(n.amt,n.chain)} come${i?"":"s"} ${f}.`,waitFor:c}},ready(t){let{ring:e,live:n,incoming:o}=t;if(e.you){let r=d(e.legs[0].name);return{title:"Everyone has locked",text:`${r} holds the secret and collects first.`,waitFor:`${r} to publish the secret`}}return{title:"Everyone has locked",text:`Collecting publishes the secret, which lets the others collect too.${n?` Do it before ${mt(o.deadline)}.`:""}`,actions:[["collect",`Collect ${Re(t)}`]]}},claiming(t){let{live:e,incoming:n}=t;return e&&n.state==="locked"?{title:"Your coins are ready",text:`Collect before ${mt(n.deadline)}. After that they can be taken back.`,actions:[["collect",`Collect ${Re(t)}`]]}:{title:"Collecting",text:"The secret is public. Each person opens the lock that pays them.",waitFor:"the other payments to land"}},done(t){let{ring:e,incoming:n}=t;return{title:n.state==="claimed"?`You received ${Re(t)}`:"This swap is closed",text:`It landed on ${d(I(n.chain))} and took ${tt(e.done-e.t0)}. Nothing crossed a bridge.`,actions:[["new","New swap"]]}},refunding:So,refunded:So,cancelled:()=>({title:"Swap cancelled",text:"Your coins never left your wallet.",actions:[["new","New swap"]]})};function So(t){let{ring:e,live:n,mine:o,missing:r}=t,i=r?`${r.i===e.you?"You":d(r.name)} never locked. `:"",c=["new","New swap"];if(n&&o.state==="locked"){let f=Date.now()/1e3>=o.deadline;return{title:"Take your coins back",text:i+(f?`The deadline has passed, so the contract will return ${Zt(t)}.`:`The contract lets you take back ${Zt(t)} from ${mt(o.deadline)}.`),actions:f?[["refund",`Take back ${Zt(t)}`]]:[[...c,"o"]]}}let l=o.state==="refunded"?`Your ${Zt(t)} are back in your wallet.`:"You had nothing locked.";return{title:"Everyone was refunded",text:i+l,actions:[c]}}function Yr(t){return dn.key!==t&&(dn={key:t,since:Date.now()}),dn.since}var _t=(t,e)=>`<div><dt>${t}</dt><dd>${e}</dd></div>`;function Ur(t){let{ring:e,live:n,mine:o,incoming:r,received:i,title:c,text:l,actions:f=[],waitFor:p}=t,g=dt(e),H=([U,m,x=""])=>{let R=a.busy&&!x;return`<button class="btn ${x}" id="${U}"${a.busy?" disabled":""}>${R?`${d(a.busy)}${Ut}`:m}</button>`},q=p?he(`Waiting for ${p}`,Yr(e.id+p)):"",M="";return g||(M=n&&o.deadline?_t("Refund opens",mt(o.deadline)):_t("If a party leaves","Full refund")),`<div class="wh"><b>Swap ${e.id.slice(0,8)}</b><span>${g?"Closed":"In progress"}</span></div>\n    <div class="run bd"><h2>${c}</h2><p>${l}</p>${q}\n    <div class="pair">${f.map(H).join("")}</div>\n    <dl class="facts">\n      ${_t("You give",`${C(o.amt,o.chain)} on ${d(I(o.chain))}`)}\n      ${_t("You receive",`${C(i,r.chain)} on ${d(I(r.chain))}`)}\n      ${_t("Rate, fixed",`1 ${b[o.chain].coin} = ${C(r.amt/o.amt*O,r.chain)}`)}\n      ${_t("Fee, 0.1%",C(r.amt-i,r.chain))}\n      ${_t("Started",mt(e.t0))}${M}\n    </dl></div>`}function Wr({ring:t,next:e,yourTurn:n},o){return o.state==="locked"?["Locked","on"]:o.state==="claimed"?["Settled","ok"]:o.state==="refunded"?["Refunded",""]:t.state!=="locking"?["Never locked",""]:o!==e?["Next",""]:n?["Your turn","on"]:[`Locking${Ut}`,"on"]}function jr(t){let{ring:e,live:n}=t,o=e.legs.filter(l=>l.state==="claimed").length,r=e.legs.map(l=>{let[f,p]=Wr(t,l),g=l.i===e.you?"You pay":`${d(l.name)} pays`,H=(l.i+1)%e.n===e.you?"you":d(l.to),q=l.end_tx||l.lock_tx,M=n&&q?` <a href="${b[l.chain].test.scan}/tx/${d(q)}" target="_blank" rel="noopener">see it</a>`:"";return`<li>${A(l.chain)}<b>${C(l.amt,l.chain)}</b><span class="st ${p}">${f}</span><small>${g} ${H} on ${d(I(l.chain))}${M}</small></li>`}),i=e.secret?`Secret<code>${d(e.secret)}</code>`:"",c=e.secret?\'<p id="chk"></p>\':\'<p class="mute">The secret stays in the browser that started the swap until everyone has locked.</p>\';return`<section class="win"><div class="wh"><b>Payments</b><span>${o} of ${e.n} settled</span></div><ol class="steps">${r.join("")}</ol></section>\n    <section class="win"><div class="wh"><b>Proof</b>${e.state==="done"?\'<button class="lk" id="rc-open">Open receipt</button>\':"<span>One hash for every lock</span>"}</div>\n    <div class="proof"><div class="p">${Se(e.hash)}<div>SHA-256 hash<code>${d(e.hash)}</code>${i}</div></div>${c}</div></section>`}async function zr({secret:t,hash:e}){let n=await tn(Je(t))===e;s("chk")&&(s("chk").textContent=n?"Checked in your browser: the secret matches the hash.":"The secret does not match the hash.")}function Kr(t){let{ring:e,missing:n,next:o,yourTurn:r,waitFor:i}=t,c=g=>e.legs.filter(H=>g.includes(H.state)).length/e.n,l=e.legs.filter(g=>g.state==="locked").length,[f,p]={locking:[l?`${l} of ${e.n} locked`:"Matched","Waiting for every lock"],ready:["All locked","One secret opens all"],claiming:["Collecting","The secret is public"],done:["Settled",`in ${tt(e.done-e.t0)}`],refunding:["Refunding","After each deadline"],refunded:["Refunded","Every coin went back"],cancelled:["Cancelled","Nothing was locked"]}[e.state];Ft({title:f,text:p,legs:e.legs,people:e.legs.map(g=>({name:g===n?"Never locked":g.name,you:g.i===e.you,gone:g===n})),active:e.state==="locking"&&!r&&i?o.i:-1,steps:[1,c(["locked","claimed"]),c(["claimed"]),+(e.state==="done")]})}function Fe(){let{ring:t}=a,e=Dr(t);Kr(e);let n=Ur(e);(ce.card!==n||!s("card").querySelector(".run"))&&(s("card").innerHTML=ce.card=n);let o=jr(e);(ce.side!==o||!s("side").querySelector(".proof"))&&(s("side").className="low",s("side").innerHTML=ce.side=o,S("rc-open",()=>Ee(a.ring)),t.secret&&zr(t)),Wt(),S("new",()=>{Qt(),h("card"),h("refresh")}),S("cancel",()=>rt("Cancelling",async()=>{await k("ring/cancel",{ring:t.id}),Qt()})),S("lock",()=>rt(e.live?"Confirm in your wallet":"Locking",()=>Xr(e))),S("collect",()=>rt(e.live?"Confirm in your wallet":"Collecting",()=>Gr(e))),S("refund",()=>rt("Confirm in your wallet",()=>Vr(e))),document.title=e.yourTurn||s("collect")?"Your turn | Splyce":To}function Ao(t){a.busy=t,Fe()}async function Xr({ring:t,live:e,mine:n}){if(!e){a.ring=await k("ring/lock",{ring:t.id});return}let o=`tx.${t.id}`,r=L.get(o,null)||await xo(a.server.contracts[n.chain],t,n);L.set(o,r),Ao(`Waiting for ${I(n.chain)}`);for(let i=0;i<60;i++){try{let c=await k("ring/lock",{ring:t.id,tx:r});if(!c.pending){a.ring=c;return}}catch(c){if(c.status!==502)throw L.set(o,null),c}await ht(3e3)}throw new Error("Still waiting for the chain. Lock again to check the same transaction.")}async function Gr({ring:t,live:e,incoming:n}){let o=t.secret||L.get("secrets",{})[t.hash];if(!o)throw new Error("The secret is not in this browser. Open the swap in the browser that started it.");if(!e){a.ring=await k("ring/collect",{ring:t.id,secret:o});return}await $o(a.server.contracts[n.chain],n,o),await Lo(n.i,"claimed")}async function Vr({mine:t}){await ko(a.server.contracts[t.chain],t),await Lo(t.i,"refunded")}async function Lo(t,e){Ao("Waiting for the chain");for(let n=0;n<40;n++)if(await ht(2500),a.ring=await k("ring/sync",{ring:a.ring.id}).catch(()=>a.ring),a.ring.legs[t].state===e)return;throw new Error("The transaction is taking a while. This page keeps checking.")}var No=()=>a.server?.me?.offers.find(t=>t.id===a.waiting),_e="";async function qe(t){a.waiting=t,L.set("waiting",t),_e="",h("refresh");for(let e=0;e<20&&!No();e++)await ht(150)}function Et(){a.waiting=null,L.set("waiting",null),_e=""}function Oo(t){let e=String(t.left/O),n=t.min?String(Number((t.min*t.left/O).toFixed(6))):"";Object.assign(a,{give:t.give,want:t.want,amt:e,least:n,offer:t.id,prefer:null})}var Zr=t=>rt("Cancelling",async()=>{await k("offer/cancel",{id:t.id}),Oo(t),a.offer=null,Et()}),Qr=t=>rt("Starting",async()=>{Oo(t);let{give:e,want:n}=t,o=await k("quote",{give:e,want:n,amt:t.left/O,min:t.min,offer:t.id});if(!o.rings.length)throw new Error("The other side just left. Your offer keeps looking.");a.quote=o,await un(o.rings[0],t.min),Et()});function Jr(t){let e=t.match?t.match.n:2;return{people:[{name:"You",you:!0},{name:t.match?"Ready":"Looking for someone",gone:!0}],legs:[{chain:t.give,amt:t.left,state:"wait"},{chain:t.want,amt:ot(Y(t.left,t.give),t.want),state:"wait"}],title:t.match?e===2?"Someone fits":`A loop of ${e} fits`:"Looking for someone",text:t.match?"Start the swap before they move on":`Who has ${b[t.want].coin} and wants ${b[t.give].coin}, directly or in a loop`,search:!t.match,steps:[t.match?1:0,0,0,0]}}function ti(t){let{n:e,fill:n}=t.match,o=e===2?"One person wants exactly the other side.":`${e-1} people close the loop with you.`,r=n<.995?` They cover ${Math.floor(n*100)}% of your offer.`:"";return`<div class="swap-in"><h2>Found someone</h2><p>${o}${r}</p>\n    <div class="pair"><button class="btn" id="w-go"${a.busy?" disabled":""}>${d(a.busy)||"Start the swap"}</button></div></div>`}function ei(t){return`<h2>Your offer is live</h2><p>You give <b>${C(t.left,t.give)}</b> to whoever sends you <b>${b[t.want].coin}</b>.</p>\n    ${he(\'<span id="w-n"></span>\',t.at*1e3)}`}function pn(){let t=No();if(!t){a.server?.me&&!a.busy&&(Et(),h("card"));return}let e=(i,c)=>`<div><dt>${i}</dt><dd>${c}</dd></div>`,n=ot(Y(t.left,t.give),t.want),o=t.min?C(t.min*t.left,t.want):"Market rate",r=`<div class="wh"><b>Offer ${t.id.slice(0,6)}</b><span>${t.match?"Matched":"Live"}</span></div>\n    <div class="run bd">${t.match?ti(t):ei(t)}\n    <dl class="facts">\n      ${e("You give",`${C(t.left,t.give)} on ${d(I(t.give))}`)}\n      ${e("You want",`about ${C(n,t.want)} on ${d(I(t.want))}`)}\n      ${e("Least you accept",o)}\n    </dl>\n    <div class="act2 pair" style="grid-template-columns:1fr 1fr"><button class="btn o" id="w-new">New swap</button><button class="btn o" id="w-stop"${a.busy?" disabled":""}>Cancel offer</button></div>\n    <p class="under">Nothing is locked yet. The offer stays in the book while this page is open.${E()?" On the practice network, makers are bots.":""}</p></div>`;if((_e!==r||!s("w-stop"))&&(s("card").innerHTML=_e=r,oi(t),S("w-stop",()=>Zr(t)),S("w-go",()=>Qr(t)),S("w-new",()=>{Et(),a.offer=null,h("card")})),s("w-n")){let i=a.server.offers.filter(c=>!c.mine).length;s("w-n").textContent=`Checking ${i} open ${i===1?"offer":"offers"}`}Wt(),Ft(Jr(t))}function ni(t){let e=Number((ot(Y(t.left,t.give),t.want)/O).toPrecision(4)),n=new URLSearchParams({give:t.want,want:t.give,amt:e,with:t.id});return E()||n.set("net","testnet"),`${location.origin}/app?${n}`}function oi(t){let{coin:e,name:n}=b[t.want];s("side").className="low one",s("side").innerHTML=`<section class="win"><div class="wh"><b>Know someone with ${e} on ${d(n)}?</b></div>\n    <div class="inv"><p>Send them this link. It opens the other side of your offer, ready to accept.</p>\n    <div><input id="w-url" readonly aria-label="Link to your offer" value="${d(ni(t))}"><button class="btn o" id="w-copy">Copy link</button></div></div></section>`,s("w-url").onfocus=o=>o.target.select(),S("w-copy",()=>ft(s("w-url").value,"Link copied."))}var ai=1e3,ri=\'<svg width="14" height="14" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M5 2v13m0 0-3-3m3 3 3-3M13 16V3m0 0-3 3m3-3 3 3"/></svg>\',Be=()=>a.quote?.rings.find(t=>t.key===a.route)||a.quote?.rings[0],De=()=>(Number(a.amt)||0)*O,Ho=()=>Lt().length>1,mn=()=>Number(a.least)>0?Number(a.least)/Number(a.amt):0;function ii(){return E()?xt()[a.give]||0:a.walletBalances[a.give]??null}function Dt(t,{sameValue:e=!1}={}){let n=Y(De(),a.give);Object.assign(a,{least:"",offer:null,prefer:null},t),a.give===a.want&&(a.want=Lt().find(o=>o!==a.give)),e&&n&&V(a.give)&&(a.amt=String(Number((n/V(a.give)).toPrecision(4)))),le(),qt(0)}function si(t){Dt({give:t,want:t===a.want?a.give:a.want},{sameValue:!0})}function ci(t){if(t===a.give)return Dt({give:a.want,want:t},{sameValue:!0});Dt({want:t})}function li(){let t=Be();if(!t)return Dt({give:a.want,want:a.give},{sameValue:!0});Dt({give:a.want,want:a.give,amt:String(t.legs.at(-1).amt/O)})}var Io,Ro=0;function qt(t=220){clearTimeout(Io),a.error="",Mt(),Io=setTimeout(di,t)}async function di(){if(a.ring||a.waiting||!Ho())return;let t=++Ro,e=Number(a.amt),n=null,o="";if(e>0)try{let{give:r,want:i,offer:c,prefer:l}=a;n=await k("quote",{give:r,want:i,amt:e,min:mn(),offer:c,prefer:l})}catch(r){o=r.message}else o=a.amt?"Enter a number.":"Enter an amount.";t===Ro&&(a.quote=n,a.error=o,n&&!n.rings.some(r=>r.key===a.route)&&(a.route=n.rings[0]?.key),Mt())}var Po=(t,e)=>`<button class="sel" id="${t}" aria-haspopup="dialog">${A(e)}<span><b>${At(e)}</b><small>${d(I(e))}</small></span></button>`;function fi(){let t=Lt().length;s("card").innerHTML=`<div class="wh"><b>Swap</b></div><div class="run bd">\n    <h2>Testnet is not open yet</h2>\n    <p>It needs the lock contract on at least two chains. ${t?"One is ready.":"None is deployed so far."} Practice mode runs the same matching and the same hash locks.</p>\n    <button class="btn" id="to-practice">Use practice mode</button></div>`,s("side").innerHTML="",S("to-practice",()=>h("net","practice")),Fo()}function le(){if(!Ho())return fi();let t=ii(),e=t>0?\'<span class="pct"><button data-q=".25">25%</button><button data-q=".5">50%</button><button data-q="1">Max</button></span>\':"";s("card").innerHTML=`<div class="wh"><b>New swap</b><button class="lk" id="share">Copy link</button></div><div class="bd">\n    <div id="note"></div>\n    <div class="fld">\n      <div><label for="amt">You give</label>${t===null?"":`<small>Balance ${K(t)}</small>`}</div>\n      <div><input id="amt" inputmode="decimal" autocomplete="off" value="${d(a.amt)}" placeholder="0">${Po("give",a.give)}</div>\n      <div><small id="give-usd">&nbsp;</small>${e}</div>\n    </div>\n    <button class="flip" id="flip" aria-label="Switch the two coins">${ri}</button>\n    <div class="fld">\n      <div><span class="l">You receive</span></div>\n      <div><output id="get">0</output>${Po("want",a.want)}</div>\n      <div><small id="get-usd">&nbsp;</small></div>\n    </div>\n    <dl class="facts">\n      <div><dt>Rate</dt><dd id="rate"></dd></div>\n      <div><dt>Fee, already deducted</dt><dd>0.1%</dd></div>\n      <div><dt>Time on live chains</dt><dd id="time"></dd></div>\n      <div><dt><label for="least">Least you accept</label></dt><dd><input id="least" inputmode="decimal" autocomplete="off" value="${d(a.least)}" placeholder="No limit"></dd></div>\n    </dl>\n    <div id="act"></div>\n    <p class="under">${E()?"Makers on the practice network are bots. No real coins move.":"Real contracts, coins without value."}</p></div>`,s("side").className="low one",s("side").innerHTML=\'<section class="win"><div class="wh"><b>Routes</b><span>Best first</span></div><div class="alts" id="alts"></div></section>\',S("share",hn),S("flip",li),S("give",()=>Vt("Coin you give",a.give,si,Lt())),S("want",()=>Vt("Coin you receive",a.want,ci,Lt())),s("amt").oninput=n=>{a.amt=n.target.value.replace(",","."),a.offer=null,qt()},s("least").oninput=n=>{a.least=n.target.value.replace(",","."),qt()};for(let n of s("card").querySelectorAll("[data-q]"))n.onclick=()=>{let o=Number(n.dataset.q),r=o===1&&!E()?Math.max(0,t-ai):t*o;a.amt=String(Math.floor(r)/O),s("amt").value=a.amt,a.offer=null,qt(0)};Mt()}function Mt(){if(a.ring||a.waiting||!s("act"))return;let t=Be(),e=De(),n=a.error?0:t?yt(t.legs.at(-1).amt):a.quote?.market||0;s("give-usd").textContent=e?X(Y(e,a.give)):"",s("get").textContent=n?K(n):"0",s("get-usd").textContent=n?X(Y(n,a.want)):"";let o=ot(V(a.give),a.want);s("rate").textContent=o?`1 ${At(a.give)} = ${C(o,a.want)}`:"",s("time").textContent=t?`about ${tt(t.secs)}`:"when matched",ui(t,e),pi(t),mi(t),Fo()}function ui(t,e){let n="";a.setup?n=`<div class="say">${d(a.setup)}</div>`:a.noshow?n=\'<div class="say">No-show test is on: the last maker will not lock. <button id="ns-off">Turn off</button></div>\':t&&t.fill<.995&&(n=`<div class="say num">This route uses ${C(t.legs[0].amt,a.give)} of your ${K(e)}. The rest stays in your wallet.</div>`),s("note").innerHTML=n,S("ns-off",()=>{a.noshow=!1,Mt()})}function pi(t){let e=!E()&&!lt(),n=r=>`<button class="btn" disabled>${r}</button>`,o;e?o=\'<button class="btn" id="go">Connect wallet</button>\':a.busy?o=n(`${d(a.busy)}${Ut}`):a.error?o=n(d(a.error)):t?o=\'<div class="pair"><button class="btn" id="go">Review swap</button><button class="btn o" id="post">Post as an offer</button></div>\':a.quote?o=\'<button class="btn" id="post">Post this offer</button>\':o=n(`Finding a route${Ut}`),s("act").innerHTML=o,S("go",e?ke:()=>Eo(Be(),mn())),S("post",hi)}function mi(t){let e=(a.quote?.rings||[]).map(o=>`<button data-k="${o.key}" aria-pressed="${o===t}"><span><b>${o.n===2?"Direct":`Loop of ${o.n}`}</b></span>${me(o.legs.map(r=>r.chain))}<small class="hide">about ${tt(o.secs)}</small><small>${Math.floor(o.fill*100)}% filled</small></button>`),n=a.quote?"No counterparty right now. Post your offer and a loop can close later.":"Routes appear here once you enter an amount.";s("alts").innerHTML=e.join("")||`<p class="empty">${n}</p>`;for(let o of s("alts").querySelectorAll("button"))o.onclick=()=>{a.route=o.dataset.k,Mt()}}function Fo(){let t=a.error?null:Be();if(t){Ft({people:t.legs.map((e,n)=>({name:e.name,you:n===0})),legs:t.legs.map(e=>({...e,state:"wait"})),title:X(t.usd),text:t.n===2?"Direct swap":`Loop of ${t.n}`,steps:[1,0,0,0]});return}Ft({people:[{name:"You",you:!0},{name:"Open",gone:!0}],legs:[{chain:a.give,amt:De(),state:"wait"},{chain:a.want,amt:ot(Y(De(),a.give),a.want),state:"wait"}],title:a.quote?"No match yet":"Your swap",text:a.quote?"Post it as an offer and wait for a counterparty":"Two payments that only happen together"})}var hi=()=>rt("Posting",async()=>{await ye();let{give:t,want:e}=a,{id:n}=await k("offer",{give:t,want:e,amt:Number(a.amt),min:mn(),addr:lt()});await qe(n)}),hn=()=>{let t=new URLSearchParams({give:a.give,want:a.want,amt:a.amt});ft(`${location.origin}/app?${t}`,"Link to this swap copied.")};function _o(){let t=new URLSearchParams(location.search),e=t.get("give"),n=t.get("want");if(!b[e]||!b[n]||e===n)return;let o=Number(t.get("amt"));Object.assign(a,{net:t.get("net")==="testnet"?"testnet":"practice",give:e,want:n,amt:o>0?String(o):a.amt,prefer:t.get("with"),route:t.get("with")})}function qo(){let t=Lt();t.length===_.length||t.length<2||(!t.includes(a.give)||!t.includes(a.want))&&Object.assign(a,{give:t[0],want:t[1],amt:"0.001"})}var bi=["to","for","swap","on","in"],gi=4,it=0,wi=t=>_.filter(e=>[e,b[e].coin.toLowerCase(),b[e].name.toLowerCase()].some(n=>n===t||t.length>1&&n.startsWith(t)));function vi(t){let e=t.toLowerCase().split(/[\\s,>]+/).filter(r=>r&&!bi.includes(r)),n=e.find(r=>/^\\d*\\.?\\d+$/.test(r)),o=e.filter(r=>r!==n).map(wi).filter(r=>r.length);return{amt:n,coins:o}}function yi({amt:t,coins:e}){let[n,o]=e;if(!n)return[];let r=c=>`${b[c].coin} on ${b[c].name}`;return(o?n.flatMap(c=>o.filter(l=>l!==c).map(l=>[c,l])):n.slice(0,3).map(c=>[c,c==="sol"?"btc":"sol"])).slice(0,gi).map(([c,l])=>({icon:A(c),title:`Swap ${t?`${t} `:""}${r(c)}${o?` to ${r(l)}`:""}`,group:"",run:()=>h("order",{give:c,want:l,...t?{amt:String(Number(t))}:{sameValue:!0}})}))}function xi(){let t=(e,n)=>({title:e,group:"Page",run:()=>h("page",n)});return[t("Go to swap","swap"),t("Go to order book","book"),t("Go to activity","activity"),t("Go to balances","balances"),{title:"Copy a link to this swap",group:"Action",run:hn},{title:"Run a no-show test",group:"Action",run:()=>h("noshow")},{title:a.wallet?"Open your wallet":"Connect a wallet",group:"Action",run:()=>s("who").click()},{title:E()?"Switch to testnet":"Switch to practice",group:"Network",run:()=>h("net",E()?"testnet":"practice")},{title:a.light?"Dark theme":"Light theme",group:"View",run:()=>s("theme").click()},{title:"Read the lock contract",group:"Developers",run:()=>open("/SplyceLock.sol","_blank","noopener")},{title:"Back to the website",group:"Page",run:()=>h("view","home")}]}function Bo(){let t=s("pal-i").value.trim(),e=vi(t),n=t.toLowerCase(),o=xi().filter(({title:r,group:i})=>!n||e.coins.length<2&&`${r} ${i}`.toLowerCase().includes(n));return[...yi(e),...o]}function Yo(t){s("pal").close(),t.run()}function bn(){let t=Bo();it=Math.min(it,Math.max(0,t.length-1)),s("pal-l").innerHTML=t.map((e,n)=>`<button role="option" aria-selected="${n===it}">${e.icon||"<span></span>"}<span>${d(e.title)}</span><small>${e.group}</small></button>`).join("")||\'<p class="empty">Nothing found. Try a coin or a page.</p>\',[...s("pal-l").querySelectorAll("button")].forEach((e,n)=>{e.onclick=()=>Yo(t[n]),e.onpointermove=()=>{it!==n&&(it=n,[...s("pal-l").children].forEach((o,r)=>o.setAttribute("aria-selected",r===n)))}})}function Do(){W()!=="app"&&h("view","app"),s("pal-i").value="",it=0,bn(),s("pal").showModal()}function Uo(){s("srch").onclick=Do,s("pal-i").oninput=()=>{it=0,bn()},s("pal-i").onkeydown=t=>{let e=Bo();if(t.key==="ArrowDown"||t.key==="ArrowUp"){if(t.preventDefault(),!e.length)return;it=(it+(t.key==="ArrowDown"?1:e.length-1))%e.length,bn(),s("pal-l").children[it].scrollIntoView({block:"nearest"})}t.key==="Enter"&&(t.preventDefault(),e[it]&&Yo(e[it]))},addEventListener("keydown",t=>{(t.metaKey||t.ctrlKey)&&t.key.toLowerCase()==="k"&&(t.preventDefault(),s("pal").open||Do())})}var gn={waiting:2500,offers:5e3,idle:9e3},Wo;function $i(){return a.waiting&&!a.ring?gn.waiting:a.server?.me?.offers.length?gn.offers:gn.idle}async function pt(){clearTimeout(Wo);let t=E()?"practice":"testnet",e=a.server&&a.serverNet===t;if(W()==="home"&&e)return h("server");if(!(document.hidden&&!a.server?.me?.offers.length)){try{let n=await k(`state?net=${t}`);if((E()?"practice":"testnet")!==t)return;Object.assign(a,{server:n,serverNet:t,setup:""}),h("server")}catch(n){a.server||h("offline",n)}W()==="app"&&(Wo=setTimeout(pt,$i()))}}var yn={swap:{title:"Swap",path:"M3 6h11m0 0-3-3m3 3-3 3M15 12H4m0 0 3-3m-3 3 3 3"},book:{title:"Order book",path:"M3 4h12M3 9h8M3 14h5"},activity:{title:"Activity",path:"M2 9h3l2-5 4 10 2-5h3"},balances:{title:"Balances",path:"M3 5h12v9H3zM6 9h6"}},zo=t=>t==="balances"&&a.net==="testnet"?"Contracts":yn[t].title,ki=2e4,jo=0,Ko="",vn=!1;function Ye(){a.ring?Fe():a.waiting?pn():s("act")?Mt():(le(),qt(0))}function xn(){let t={book:a.server?.offers.length,activity:a.server?.me?.rings.length};s("nav").innerHTML=Object.entries(yn).map(([e,{path:n}])=>`<button data-p="${e}"${a.page===e?\' aria-current="page"\':""}><svg viewBox="0 0 18 18"><path d="${n}"/></svg>${zo(e)}<em>${t[e]||""}</em></button>`).join("");for(let e of s("nav").children)e.onclick=()=>Ct(e.dataset.p)}function Si(){let{stat:t}=a.server;s("stat-h").textContent=E()?"Settled in practice":"Settled on testnet",s("s-n").textContent=t.n.toLocaleString("en-US"),s("s-usd").textContent=X(Math.round(t.usd)),s("s-t").textContent=t.n?tt(t.secs):"–"}function Ti(){xn(),Si(),bo(),uo(),Me()}function $n(){document.body.className=W()==="app"&&a.light?"lt":"dk",s("theme").textContent=a.light?"Dark theme":"Light theme",Z()}function Ct(t){a.page=t,s("pg-t").textContent=zo(t);for(let e of Object.keys(yn))s(`p-${e}`).hidden=e!==t;xn(),ne(),Z()}function kn(){return ue()?(et("Finish the swap in progress first."),!0):!1}function Ei({sameValue:t,...e}){kn()||(a.ring&&Qt(),Et(),Dt(e,{sameValue:t}),Ct("swap"))}function Xo(t){He(),Pe(t),Ct("swap")}async function Mi(t){kn()||(a.ring&&Qt(),Ct("swap"),await qe(t),Ye())}function Ci(){if(a.ring||a.busy)return;let t=a.server.me?.rings.find(e=>{let{legs:n,you:o,n:r,state:i,net:c}=e,l=a.waiting&&o>0&&!dt(e),f=i==="locking"&&o>0&&n.findIndex(g=>g.state==="wait")===o,p=c==="testnet"&&i==="claiming"&&n[(o+r-1)%r].state==="locked";return l||f||p});t&&(Et(),Xo(t),et("Someone took your offer."))}async function Ai(){if(qo(),await Co())return;let t=L.get("waiting",null);t&&a.server.me?.offers.some(({id:e})=>e===t)&&(a.waiting=t),Ye()}function Go(t={}){He(),vn=!1,s("card").innerHTML=Ko,s("side").innerHTML="",Object.assign(a,{ring:null,waiting:null,server:null,serverNet:"",quote:null,offer:null,prefer:null,...t}),pt()}function wn(t){a.net!==t&&(L.set("net",t),Go({net:t,noshow:!1,give:"btc",want:"sol",amt:"0.05",least:""}),Vo(),Ct(a.page))}function Vo(){for(let t of s("nets").children)t.setAttribute("aria-pressed",t.dataset.net===a.net)}function Ue({animate:t}){$n(),xn(),se(),t&&(Ne(),ge()),a.serverNet&&a.serverNet!==a.net?Object.assign(a,{server:null,serverNet:""}):a.server&&!a.ring&&!a.waiting&&Ye(),pt()}var Zo=$n;function Qo(){wo(),go(),Uo(),Vo(),Ct("swap");for(let t of s("nets").children)t.onclick=()=>wn(t.dataset.net);s("who").onclick=ke,s("theme").onclick=()=>{a.light=!a.light,L.set("light7",a.light),$n()},setInterval(Wt,500),Ko=s("card").innerHTML,B("server",()=>{W()==="app"&&(Ti(),Rt(),vn?(Ci(),a.waiting&&!a.ring&&pn()):(vn=!0,Ai()),a.net==="testnet"&&Date.now()-jo>ki&&(jo=Date.now(),on()))}),B("offline",t=>{s("card").innerHTML=`<div class="wh"><b>Swap</b></div><div class="run bd"><h2>${a.setup?"One step left":"Splyce is not answering"}</h2><p>${d(t.message)}</p></div>`}),B("card",Ye),B("refresh",pt),B("order",Ei),B("open",Xo),B("watch",Mi),B("page",Ct),B("net",wn),B("account",()=>Go()),B("quote",()=>{W()==="app"&&!a.ring&&!a.waiting&&qt(0)}),B("wallet",()=>{se(),Rt(),!a.ring&&!a.waiting&&s("act")&&le(),a.server&&Me()}),B("balances",()=>{if(Rt(),a.net!=="testnet"||!a.server)return;Me();let t=s("card").contains(document.activeElement)&&document.activeElement.tagName==="INPUT";!a.ring&&!a.waiting&&s("act")&&!t&&le()}),B("noshow",()=>{if(kn())return h("view","app");a.ring&&Qt(),Et(),a.net!=="practice"&&wn("practice"),a.noshow=!0,h("view","app"),Ct("swap"),s("act")&&Mt()}),document.addEventListener("visibilitychange",()=>{document.hidden||(Z(),pt())})}var v={give:"btc",want:"sol",amt:"0.05",legs:null,route:null,touched:!1};var Jo,ta=0;function ea(t,e){let n=b[e].name.replace(" Chain","");s(t).innerHTML=`${A(e)}${b[e].coin}<span>${d(n)}</span>`}function Li(t){let e=t.filter(n=>n.fill>.995);return e.find(n=>n.n===3)||e[0]||t[0]||null}function Ni(t,e,n){if(e)return e;if(t?.n===2)return`Direct, with ${t.legs[1].name}`;if(t){let o=t.legs.slice(1,-1).map(r=>b[r.chain].name);return`Loop of ${t.n}, through ${o.join(" and ")}`}return n?"No match now, post it as an offer":"Looking for a route"}async function Oi(){let{give:t,want:e}=v,n=Number(v.amt)||0,o=++ta,r=null,i="";if(a.server&&n>0)try{let{rings:l}=await k(`quote?${new URLSearchParams({give:t,want:e,amt:n})}`,null);r=Li(l)}catch(l){i=l.message}if(o!==ta)return;let c=r?yt(r.legs.at(-1).amt):ot(n*V(t),e);s("hs-get").textContent=c?K(c):"0",s("hs-how").textContent=Ni(r,i,a.server&&c),v.route=r?.key||null,v.legs=r?.legs||[{chain:t,amt:Math.round(n*O),name:"You"},{chain:e,amt:Math.round(c)||O,name:"Someone"}],h("home:changed"),Z()}function Jt(t=260){ea("hs-give",v.give),ea("hs-want",v.want),clearTimeout(Jo),Jo=setTimeout(Oi,t)}function Sn(t){let e=Y((Number(v.amt)||0)*O,v.give);e&&V(t)&&(v.amt=String(Number((e/V(t)).toPrecision(3))),s("hs-amt").value=v.amt),t===v.want&&(v.want=v.give),v.give=t,v.touched=!0,Jt(0)}function Tn(t){if(t===v.give)return Sn(v.want);v.want=t,v.touched=!0,Jt(0)}function na(){s("hs-amt").oninput=t=>{v.amt=t.target.value.replace(",","."),v.touched=!0,Jt()},s("hs-give").onclick=()=>Vt("Coin you give",v.give,Sn,_),s("hs-want").onclick=()=>Vt("Coin you receive",v.want,Tn,_),s("hs-flip").onclick=()=>Sn(v.want),Jt(0)}var ra=[["You",120],["Party 3",150],["Party 2",180]],ia=210;function oa(t){if(t<60)return`${t} min`;let e=t%60;return`${Math.floor(t/60)} h${e?` ${String(e).padStart(2,"0")}`:""}`}function Ii(t){return t<120?"Every lock is in place and everyone can still collect. You go first.":t<150?"Your window is closed. If you never collected, the payment meant for you goes back to its sender.":t<180?"Only party 2 can still collect.":"Every deadline has passed. Coins nobody collected are back with their senders."}function aa(){let t=Number(s("ck-r").value);s("ck").textContent=t?oa(t):"Start",s("ck-t").textContent=Ii(t),[...s("ck-l").children].forEach((e,n)=>{let o=ra[n][1];e.style.setProperty("--n",Math.min(t,o)/ia),e.classList.toggle("x",t>=o),e.lastChild.textContent=t<o?`${oa(o-t)} left`:"Refunded"})}function sa(){s("ck-l").innerHTML=ra.map(([t,e])=>`<div class="rw" style="--e:${e/ia}"><span>${t}</span><div class="bar"></div><span></span></div>`).join(""),s("ck-r").oninput=aa,aa()}var ca=`// SPDX-License-Identifier: MIT\npragma solidity 0.8.28;\n\n/// Splyce lock: holds one leg of a swap ring in the chain\'s native coin.\n/// The coins can only go two ways: to \\`to\\` with the secret before the deadline,\n/// or back to \\`from\\` after it. Nobody, including the deployer, can redirect them.\ncontract SplyceLock {\n    struct Lock {\n        address from;\n        uint64 deadline;\n        uint8 state; // 0 none, 1 locked, 2 claimed, 3 refunded\n        address to;\n        uint128 amount;\n        bytes32 hash;\n    }\n\n    uint256 public constant FEE_DIVISOR = 1000; // 0.1%, taken only when a leg is claimed\n    uint256 public constant MAX_TIME = 2 days;\n    address public feeTo;\n    uint256 public fees;\n    mapping(bytes32 => Lock) public locks;\n\n    event Locked(bytes32 indexed id, bytes32 indexed ring, bytes32 indexed hash, address from, address to, uint256 amount, uint256 deadline);\n    event Claimed(bytes32 indexed id, bytes32 secret);\n    event Refunded(bytes32 indexed id);\n\n    constructor() { feeTo = msg.sender; }\n\n    function lock(bytes32 ring, bytes32 hash, address to, uint64 deadline) external payable returns (bytes32 id) {\n        require(msg.value > 0 && msg.value <= type(uint128).max, "amount");\n        require(to != address(0), "to");\n        require(deadline > block.timestamp && deadline <= block.timestamp + MAX_TIME, "deadline");\n        id = keccak256(abi.encode(ring, hash, msg.sender, to, msg.value, deadline));\n        require(locks[id].state == 0, "exists");\n        locks[id] = Lock(msg.sender, deadline, 1, to, uint128(msg.value), hash);\n        emit Locked(id, ring, hash, msg.sender, to, msg.value, deadline);\n    }\n\n    /// Anyone may submit the secret; the coins always go to \\`to\\`.\n    function claim(bytes32 id, bytes32 secret) external {\n        Lock storage l = locks[id];\n        require(l.state == 1, "state");\n        require(block.timestamp < l.deadline, "late");\n        require(sha256(abi.encodePacked(secret)) == l.hash, "secret");\n        l.state = 2;\n        uint256 fee = l.amount / FEE_DIVISOR;\n        fees += fee;\n        emit Claimed(id, secret);\n        _send(l.to, l.amount - fee);\n    }\n\n    /// Anyone may trigger it after the deadline; the coins always return to \\`from\\`.\n    function refund(bytes32 id) external {\n        Lock storage l = locks[id];\n        require(l.state == 1, "state");\n        require(block.timestamp >= l.deadline, "early");\n        l.state = 3;\n        emit Refunded(id);\n        _send(l.from, l.amount);\n    }\n\n    function collect() external {\n        uint256 f = fees;\n        fees = 0;\n        _send(feeTo, f);\n    }\n\n    function _send(address a, uint256 v) private {\n        (bool ok, ) = a.call{value: v}("");\n        require(ok, "send");\n    }\n}\n`;var Pi=[["POST","/api/account","New account and token"],["GET","/api/state","Book, prices, your swaps"],["GET","/api/quote","Every route that fits"],["POST","/api/offer","Post an open offer"],["POST","/api/ring","Start a swap"],["POST","/api/ring/lock","Lock your payment"],["POST","/api/ring/collect","Publish the secret"],["GET","/api/ring/ID","State of a swap"]],Hi=t=>({"New account":`curl -X POST ${t}/api/account\n\n# {"token":"...","name":"Trader 7F3A"}\n# Send it with every call that trades:\n# Authorization: Bearer TOKEN`,Quote:`curl "${t}/api/quote?give=btc&want=sol&amt=0.05"\n\n# rings: every way to close the circle, best first\n# key: the ring to start\n# coins: ${_.join(", ")}`,"Start and lock":`# hash = SHA-256 of 32 random bytes you keep secret\ncurl -X POST ${t}/api/ring \\\\\n  -H "Authorization: Bearer TOKEN" \\\\\n  -d \'{"give":"btc","want":"sol","amt":0.05,\n       "key":"KEY","hash":"HASH"}\'\n\ncurl -X POST ${t}/api/ring/lock \\\\\n  -H "Authorization: Bearer TOKEN" -d \'{"ring":"ID"}\'`,Collect:`# poll until "state" is "ready"\ncurl ${t}/api/ring/ID\n\ncurl -X POST ${t}/api/ring/collect \\\\\n  -H "Authorization: Bearer TOKEN" \\\\\n  -d \'{"ring":"ID","secret":"SECRET"}\'`}),la={claim:"Pays the receiver, and only the receiver. Whoever sends the secret, the coins go to the address set when they were locked.",refund:"Pays the sender back, and only the sender. It works once the deadline has passed, and never before.",lock:"Holds one payment. The receiver, the hash and the deadline are written once. No function can change them."};function Fi(t){let[e]=ca.match(new RegExp(`(?: {4}///.*\\\\n)* {4}function ${t}\\\\([\\\\s\\\\S]*?\\\\n {4}\\\\}`));return e.replace(/^ {4}/gm,"")}var _i=/\\b(function|external|payable|returns|require|emit|storage|return|bytes32|uint256|uint128|uint64|address)\\b/g,qi=t=>d(t).replace(/^(\\/\\/\\/.*)$/gm,"<i>$1</i>").replace(/^(?!<i>).*$/gm,e=>e.replace(_i,"<b>$1</b>"));function da(t,e,n){t.innerHTML=e.map(r=>`<button>${r}</button>`).join("");let o=r=>{for(let i of t.children)i.setAttribute("aria-pressed",i.textContent===r);n(r)};for(let r of t.children)r.onclick=()=>o(r.textContent);o(e[0])}function fa(){s("ep").innerHTML=Pi.map(([e,n,o])=>`<tr><td>${e}</td><td><code>${n}</code></td><td>${o}</td></tr>`).join("");let t=Hi(location.origin);da(s("tabs"),["Quote","New account","Start and lock","Collect"],e=>{s("snip").textContent=t[e],s("copy").onclick=()=>ft(t[e],"Copied.")}),da(s("os-tabs"),Object.keys(la),e=>{s("os-code").innerHTML=qi(Fi(e)),s("os-say").textContent=la[e]})}var Di=["zero","one","two","three","four","five","six","seven","eight","nine"],Bi={id:"5c1f09ab77e24d03",hash:"ad070f10821924e23bdb23a6f39656b1c33a631f5e822ca67fd9035b48cdccf5",secret:"9d8b1d288de038d5946c7f4993b14462b915a9e3ca927d2d1de21ebba7f24119",usd:2436.2,t0:0,done:9,legs:[{chain:"btc",amt:5e4,name:"Trader 7F3A",to:"Maker 16"},{chain:"base",amt:1561667,name:"Maker 16",to:"Maker 22"},{chain:"sol",amt:40671118,name:"Maker 22",to:"Trader 7F3A"}],sample:!0},ua=!1,pa={};function de(t,e){return pa[t]===e?!1:(s(t).innerHTML=pa[t]=e,!0)}function En(t){let e=a.server?.offers||[],n=_.map(o=>{let r=e.filter(f=>f.give===o).length,{name:i,coin:c}=b[o],l=V(o)?`, ${X(V(o))}`:"";return`<button data-k="${o}" aria-label="Receive ${c} on ${d(i)}">${A(o)}<b>${d(i.replace(" Chain",""))}</b><small>${c}${l}</small><small>${r} ${r===1?"offer":"offers"}</small></button>`}).join("");if(de("chs",n))for(let o of s("chs").children)o.onclick=()=>t(o.dataset.k)}function Yi(){let{contracts:t}=a.server,e=_.map(n=>{let{name:o,coin:r,secs:i,test:c}=b[n],l=t[n],f=l?`<a href="${c.scan}/address/${d(l)}" target="_blank" rel="noopener">${d($t(l))}</a>`:`<span class="mute">${c?"Not deployed yet":"In design"}</span>`;return`<tr><td><span class="a">${A(n)}<span><b>${d(o)}</b> <small>${r}</small></span></span></td><td><div class="lane" style="--s:${i}"></div></td><td class="h">about ${tt(i)}</td><td class="h">${f}</td><td>${l?"Practice, testnet":"Practice"}</td></tr>`});de("nt",e.join(""))}function Ui(){let t=a.server.site,e=[["X",t.x],["Telegram",t.tg]].filter(([,n])=>n);de("links",e.map(([n,o])=>`<a href="${d(o)}" target="_blank" rel="noopener">${n}</a>`).join(""));for(let n of document.querySelectorAll("[data-github]"))n.hidden=!t.github,t.github&&(n.href=t.github);s("os-h").textContent=t.github?"Open source, down to the lock":"The lock is open source",s("os-p").textContent=t.github?"The contract, the matching engine, this site: everything is on GitHub under the MIT licence. Read it, run your own copy, or make it better.":"The contract that holds the coins is public under the MIT licence. It fits on one page, and these are the functions that matter."}function Wi(){let t=a.server.site,e=[["Ticker","$SPLYCE"],["Network",d(t.token_chain||"Announced at launch")],["Contract address",t.ca?`<span style="overflow-wrap:anywhere">${d(t.ca)}</span>`:"Not launched. The only official address will be shown here."],["Role","Bond for watchers, planned"]];de("tk",e.map(([o,r])=>`<tr><td class="mute">${o}</td><td style="text-align:right;font-weight:600;padding-block:14px;height:auto">${r}</td></tr>`).join(""));let n=t.buy?`<a class="btn" href="${d(t.buy)}" target="_blank" rel="noopener">Buy $SPLYCE</a>`:"";de("tk-b",t.ca?`${n}<button class="btn o" id="ca-copy">Copy address</button>`:""),S("ca-copy",()=>ft(t.ca,"Address copied."))}async function ji(){if(ua)return;ua=!0,s("receipt").innerHTML=Te(Bi);let[t]=a.server.feed;if(t)try{let e=await k(`ring/${t.id}`);e.secret&&(s("receipt").innerHTML=Te(e))}catch{}}function ma(){let{server:t}=a;if(Ui(),Wi(),s("px").textContent=t.price_live?`Prices updated ${mt(t.price_at)}`:`Saved prices from ${new Date(t.price_at*1e3).toLocaleDateString("en-GB",{day:"numeric",month:"short"})}`,Yi(),!E())return;let e=t.offers.reduce((n,o)=>n+Y(o.left,o.give),0);s("m-offers").textContent=t.offers.length,s("m-value").textContent=X(Math.round(e)),s("m-swaps").textContent=t.stat.n.toLocaleString("en-US"),s("m-time").textContent=t.stat.n?tt(t.stat.secs):"–",ji()}function ha(){s("ch-note").textContent=`Practice runs on all nine. The lock contract covers ${Di[Yt.length]} of them, on testnet first. Bitcoin, Solana and Sui need their own lock program.`}var ba=["You","Mina","Theo","Ada"],zi=["base","eth","bnb","btc","sol"],Ki={2:[[.15,.5],[.85,.5]],3:[[.15,.7],[.5,.23],[.85,.7]],4:[[.15,.24],[.85,.24],[.85,.76],[.15,.76]]},Xi={2:[[.5,.13],[.5,.87]],3:[[.26,.13],[.74,.5],[.26,.87]],4:[[.5,.12],[.76,.5],[.5,.88],[.24,.5]]},Gi={2:[.5,.5],3:[.5,.56],4:[.5,.5]},ct=3,ga=t=>`${b[t].coin} on ${b[t].name}`;function Vi(t){let[e,...n]=t,o=n.at(-1),r=b[e].coin;return ct===2?["Someone wants exactly your trade",`Mina has ${ga(o)} and wants your ${r}. You pay each other, each on your own chain. Neither of you can take the money and run.`]:ct===3?["A third person closes the loop",`Nobody wants your exact trade. Mina wants your ${r} but only has ${ga(n[0])}. Theo wants that, and has the ${b[o].coin} you are after. Each of you pays the next one.`]:["Four people can do it too","Each person gives what the next one wants. Splyce looks for these circles, so nobody has to know anybody."]}function Zi(t,e,n,[o,r]){let i=e[t],c=e[(t+ct-1)%ct],l=(f,p,g)=>`<div><dt>${f}</dt><dd data-sign="${p}">${A(g)}${C(ot(n,g),g)}</dd></div>`;return`<article class="per${t?"":" you"}" style="left:${o*100}%;top:${r*100}%">${It(ba[t])}<h3>${ba[t]}</h3><dl>${l("Gives","−",i)}${l("Gets","+",c)}</dl></article>`}function Qi(t,e){let n=ct===2?46:0,o=Math.hypot(e[0]-t[0],e[1]-t[1])||1,r=[-(e[1]-t[1])/o*n,(e[0]-t[0])/o*n],i=([c,l])=>[c+r[0],l+r[1]];return[i(t),i(e)]}function We(){let t=s("pp"),e=Q(t).width<880;t.classList.toggle("narrow",e);let{width:n,height:o}=Q(t);if(!n||!V(v.give))return;let r=zi.concat(_).filter(m=>m!==v.give&&m!==v.want),i=[v.give,...r.slice(0,ct-2),v.want],c=Y((Number(v.amt)||.05)*O,v.give),l=(e?Xi:Ki)[ct],f=l.map(([m,x])=>[m*n,x*o]),p="",g="";f.forEach((m,x)=>{let[R,j]=Qi(m,f[(x+1)%ct]),u=[(R[0]+j[0])/2,(R[1]+j[1])/2],w=y=>`${y.toFixed(1)}px`;p+=`<path d="M${R.map(Math.round).join(" ")}L${j.map(Math.round).join(" ")}"/>`,g+=`<div class="lock" style="left:${w(u[0])};top:${w(u[1])}"></div>`,g+=`<img class="pay" src="/i/${i[x]}.svg" alt="" style="--x0:${w(R[0])};--y0:${w(R[1])};--xm:${w(u[0])};--ym:${w(u[1])};--x1:${w(j[0])};--y1:${w(j[1])}">`});let[H,q]=Gi[ct];t.innerHTML=`<svg class="ln" aria-hidden="true">${p}</svg>${g}<div class="phase" style="left:${H*100}%;top:${q*100}%" aria-hidden="true"><span>Everyone locks</span><span>Every lock is shut</span><span>Everyone is paid</span></div>${l.map((m,x)=>Zi(x,i,c,m)).join("")}`;let[M,U]=Vi(i);s("pp-h").textContent=M,s("pp-p").textContent=U;for(let m of s("pp-n").children)m.setAttribute("aria-pressed",Number(m.dataset.n)===ct)}function wa(){for(let e of s("pp-n").children)e.onclick=()=>{ct=Number(e.dataset.n),We()};let t=0;new ResizeObserver(([e])=>{Math.abs(e.contentRect.width-t)<2||(t=e.contentRect.width,We())}).observe(s("pp"))}var xa=[["Match","The engine finds a direct counterparty, or closes a loop of three or four people."],["Lock","Everyone locks on their own chain, under the same hash. Each lock closes one link."],["Settle","One secret opens every lock. Each payment lands on its own chain, as a native coin."],["Or unwind","If one lock never comes, the secret is never shown. The links fall apart and every sender is refunded."]],[va,Ji,ya,je]=[0,1,2,3],fe;function $a(){fe=Xt(s("hv")),s("hs").innerHTML=xa.map(([t,e],n)=>`<li><button><i>${n+1}</i><b>${t}</b><p><span>${e}</span></p></button></li>`).join(""),[...s("hs").children].forEach((t,e)=>{t.firstChild.onclick=()=>{let n=s("protocol"),o=n.offsetHeight-innerHeight;scrollTo({top:Q(n).top+scrollY+o*(e*.25+.16)})}})}var ka=()=>fe.remeasure();function ts(t,e,n,o){let r=t===e-1,i={[va]:!1,[Ji]:o>(t+.35)/(e+.4),[ya]:!0,[je]:!r&&o<.3}[n],c=n===ya&&o>(e-1-t+.3)/(e+.3),l=n===je&&o>.3,f=n===je&&r,p=0;n===va&&o<.35&&(p=.8),l&&(p=r?1.5:.9);let g=t?"":"You pay";return i&&(g="Locked"),c&&(g="Settled"),l&&(g="Refunded"),f&&(g="Never locked"),{locked:i,paid:c,word:g,link:{gap:i?0:.5,lit:f?.12:i?1:.42,done:c?1:0,off:p?Le[e][t].map(H=>H*p):Ht}}}function es(t,e,n,o){let r=o.filter(l=>l.locked).length,i=o.filter(l=>l.paid).length,c=e>.3;return[[e<.35?"Matching":n===2?"Direct swap":`Loop of ${n}`,`${At(v.give)} for ${At(v.want)}, ${n} payments on ${n} chains`],[`${r} of ${n} locked`,"Nothing moves until every link is closed"],[i===n?"Settled":`${i} of ${n} settled`,"The secret is public, every lock opens"],[c?"Everyone refunded":"One lock is missing","The others come free, no one loses a coin"]][t]}function Sa(t,e){let n=Q(s("hv")),o=Q(s("protocol"));if(!v.legs||!gt(n)||!gt(o))return null;let r=Tt((64-o.top)/(o.height-innerHeight))*xa.length,i=Math.min(je,Math.floor(r)),c=Tt(r-i),l=v.legs.length,f=v.legs.map((M,U)=>ts(U,l,i,c));fe.step(l,f.map(M=>M.link),e,v.legs.map(M=>M.chain).join()),[...s("hs").children].forEach((M,U)=>{M.style.setProperty("--p",U<i?1:U===i?c.toFixed(3):0),U===i?M.firstChild.setAttribute("aria-current","step"):M.firstChild.removeAttribute("aria-current")});let[p,g]=es(i,c,l,f);s("hv-b").textContent=p,s("hv-s").textContent=g;let H=n.width<560,q=fe.picture(n,t,[0,.1],H?.66:.74);return fe.label(n,v.legs.map((M,U)=>({html:`${A(M.chain)}<b>${C(M.amt,M.chain)}</b><span>${f[U].word||`${d(M.name)} pays`}</span>`,className:f[U].paid?"claimed":f[U].locked?"locked":""})),H?112:96),{...q,ink:Nt,accent:zt,grid:.12}}function Ta(t){Tn(t),s("ask").scrollIntoView({block:"center"})}function Ea(){$a(),na(),wa(),sa(),fa(),ha(),En(Ta);let t=!0;B("home:changed",We),B("server",()=>{W()==="home"&&(En(Ta),ma(),t&&Jt(0),t=!1)})}var ns=new Path2D("M55 8V19H23.75a3.75 3.75 0 0 0 0 7.5H33.8L26.8 37.5H23.75A14.75 14.75 0 0 1 23.75 8ZM9 56V45H40.25a3.75 3.75 0 0 0 0-7.5H30.2L37.2 26.5H40.25A14.75 14.75 0 0 1 40.25 56Z"),os=[[-3.4,1.3,.4],[3.2,1.7,-.5],[.4,-3.4,.5]],La=1050,Ma=1300,Bt=0,Mn=0,Cn=null,Ca=Xt(),Na=()=>{Bt=performance.now()},Oa=()=>{Bt=0};function as(t){if(!Bt)return[0,1,2].map(()=>({gap:0,lit:1,done:0}));let e=t-Bt-La;return e>Ma+700&&(Bt=0),os.map((n,o)=>{let r=Bn(be(0,Ma,e-o*110));return{off:n.map(i=>i*(1-r)),gap:.5*(1-be(.86,1,r)),lit:at(.3,1,be(.8,1,r)),done:0}})}function rs(t){let e=Q(s("hero").querySelector(".t"));return ve(t,e.left-10,e.top+40,Math.min(e.right,e.left+640),e.bottom-26)}function is(t,e,n,o){let r={left:0,top:t.top,width:t.width,height:t.height},i=t.width/t.height;return{...Ot(r,e),kind:1,n:3,zoom:o?.132:Math.min(.36,i*.24),at:o?[0,.6]:[i*.5,.17],turn:[.5+Math.sin(e*.16)*.14+P.y*.1,.7+e*.1+P.x*.16,.1],links:as(n),wave:o?.8:1,keep:rs(r),ink:Nt,accent:zt,reveal:Mn}}function Aa(t,e,n,o){let r=document.createElement("canvas");r.width=e,r.height=n;let i=r.getContext("2d");return i.fillStyle="#fff",o(i,e,n),{key:t,canvas:r}}function Ia(){return Cn??={word:Aa("word",2048,900,(t,e,n)=>{t.font="600 400px Funnel",t.letterSpacing="-18px",t.textAlign="center";let o=e*.97/t.measureText("Splyce").width;t.setTransform(o,0,0,o,e/2,n*.8),t.fillText("Splyce",-6,0)}),coin:Aa("coin",1024,1024,t=>{t.setTransform(9.6,0,0,9.6,204,204),t.fill(ns)})},Cn}var Ra=()=>{Cn=null};function ss(t,e,n){return{...Ot(t,e),kind:4,zoom:Math.min(.34,t.width/t.height*(n?.32:.22)),at:[0,0],turn:[.48+P.y*.1,.62+Math.sin(e*.2)*.2+P.x*.16,0],ink:ae,invert:!0}}function cs(t,e){return{...Ot(t,e),kind:2,zoom:Math.min(.47,t.width/t.height*.44),at:[0,0],turn:[.24+P.y*.12,Math.sin(e*.45)*.95+P.x*.2,0],ink:[1,1,1],art:Ia().coin,levels:4}}function Pa({time:t,dt:e,now:n}){let o=innerWidth<760,r=[],i=(p,g)=>{let H=Q(s(p));gt(H)&&r.push(g(H))};s("head").classList.toggle("on",scrollY>24),(!Bt||n-Bt>La-300)&&(Mn=st(Mn,1.05,e,900));let c=Q(s("hero"));if(gt(c)){let p=is(c,t,n,o);oe()?r.push(we(p,n)):r.push(p),jt(p)}else jt(null);let l=Sa(t,e);l&&r.push(l),i("p-vault",p=>ss(p,t,o)),i("p-link",p=>{let g=[0,1,2].map(()=>({gap:0,lit:1}));return Ca.step(3,g,e,"closed"),{...Ca.picture(p,t+3,[0,0],.8),ink:ae,invert:!0}}),i("p-coin",p=>cs(p,t)),i("p-word",p=>({...Ot({left:0,top:p.top,width:innerWidth,height:p.height},t),kind:3,ink:Nt,art:Ia().word,levels:4}));let f=gt(Q(s("rh")));return f&&s("rh").style.setProperty("--now",G?.4:(t%60/60).toFixed(4)),{views:r,alive:f}}var ls=3e3,Ha=document.documentElement;async function Fa(){if(G||Ha.classList.contains("ready"))return;try{sessionStorage.setItem("splyce.intro","1")}catch{}Na();let t=()=>Ha.classList.add("ready"),e=()=>{t(),Oa()};for(let n of["pointerdown","wheel","keydown","touchmove"])addEventListener(n,e,{once:!0,passive:!0});await ht(ls),t();for(let n of["pointerdown","wheel","keydown","touchmove"])removeEventListener(n,e)}var ds=180,fs=1200,ze=document.documentElement,_a,An=!1;function us(){v.touched&&!ue()&&a.net==="practice"&&h("order",{give:v.give,want:v.want,amt:v.amt,route:v.route}),v.touched=!1}function Nn(){ze.classList.add("entering"),clearTimeout(_a),_a=setTimeout(()=>ze.classList.remove("entering"),fs)}async function Ln(t,{push:e=!0}={}){if(!An){if(W()===t)return ne();G||(An=!0,ze.classList.add("leaving","ready"),await ht(ds),ze.classList.remove("leaving"),Nn(),An=!1),document.body.dataset.view=t,e&&history.pushState({},"",t==="app"?"/app":"/"),ne(),t==="app"?(Ue({animate:!G}),us()):(Zo(),Ne(),ge(),pt())}}function qa(){B("view",t=>Ln(t)),addEventListener("popstate",()=>Ln(location.pathname==="/app"?"app":"home",{push:!1}));for(let t of document.querySelectorAll("[data-go]"))t.addEventListener("click",e=>{e.metaKey||e.ctrlKey||e.shiftKey||(e.preventDefault(),t.id==="hgo"&&(v.touched=!0),Ln(t.dataset.go))})}Qn();Qe("home",Pa);Qe("app",yo);qn();_o();Ea();Qo();qa();co(Rt);se();s("noshow").onclick=()=>h("noshow");W()==="app"?(Nn(),Ue({animate:!1})):pt();Fa();Z();document.fonts?.ready.then(()=>{vo(),ka(),Ra(),Z()});location.hash.length>1&&setTimeout(()=>document.getElementById(location.hash.slice(1))?.scrollIntoView(),60);})();<\/script>\n</body>\n</html>\n', csp: "default-src 'none'; script-src 'sha256-Nu8RS5A8Awhxc0WgUKRFBzhypNNEjuYCBGjqzAFyZA0=' 'sha256-JOBKGiufe7ACPUJLYbTmYo/kpo6xA+QwEeVqL2TC3z8=' https://static.cloudflareinsights.com; style-src 'unsafe-inline'; img-src 'self' data:; font-src https://cdn.jsdelivr.net; connect-src 'self' https://cloudflareinsights.com; base-uri 'none'; form-action 'self'; frame-ancestors 'none'" };

// src/shared/bytes.js
var toHex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
var fromHex = (hex) => new Uint8Array((hex.match(/../g) || []).map((pair) => parseInt(pair, 16)));
var sha256Hex = async (bytes) => toHex(await crypto.subtle.digest("SHA-256", bytes));
var randomHex = (length) => toHex(crypto.getRandomValues(new Uint8Array(length)));

// src/worker/db.js
var SCHEMA = [
  `CREATE TABLE IF NOT EXISTS hw_accounts(id TEXT PRIMARY KEY, name TEXT, at INTEGER, seen INTEGER)`,
  `CREATE TABLE IF NOT EXISTS hw_balances(acct TEXT, chain TEXT, amt INTEGER NOT NULL CHECK(amt>=0), PRIMARY KEY(acct,chain))`,
  `CREATE TABLE IF NOT EXISTS hw_offers(id TEXT PRIMARY KEY, net TEXT, acct TEXT, name TEXT, addr TEXT, give TEXT, amt INTEGER, left INTEGER NOT NULL CHECK(left>=0), want TEXT, min REAL, bot INTEGER, state TEXT, at INTEGER)`,
  `CREATE INDEX IF NOT EXISTS hw_offers_open ON hw_offers(net,state,at)`,
  `CREATE INDEX IF NOT EXISTS hw_offers_acct ON hw_offers(acct,state)`,
  `CREATE TABLE IF NOT EXISTS hw_rings(id TEXT PRIMARY KEY, net TEXT, hash TEXT, secret TEXT, state TEXT, n INTEGER, usd REAL, t0 INTEGER, expire INTEGER, noshow INTEGER, done INTEGER, offer TEXT)`,
  `CREATE INDEX IF NOT EXISTS hw_rings_done ON hw_rings(net,state,done)`,
  `CREATE TABLE IF NOT EXISTS hw_legs(ring TEXT, i INTEGER, chain TEXT, amt INTEGER, acct TEXT, name TEXT, addr TEXT, to_acct TEXT, to_name TEXT, to_addr TEXT, offer TEXT, bot INTEGER, to_bot INTEGER, state TEXT, due INTEGER, deadline INTEGER, lock_id TEXT, lock_tx TEXT, end_tx TEXT, PRIMARY KEY(ring,i))`,
  `CREATE INDEX IF NOT EXISTS hw_legs_acct ON hw_legs(acct)`,
  `CREATE TABLE IF NOT EXISTS hw_contracts(chain TEXT PRIMARY KEY, addr TEXT, tx TEXT, at INTEGER)`,
  `CREATE TABLE IF NOT EXISTS hw_stats(net TEXT PRIMARY KEY, n INTEGER, usd REAL, secs INTEGER)`,
  `CREATE TABLE IF NOT EXISTS hw_meta(k TEXT PRIMARY KEY, v TEXT)`,
  // wallet sign-in
  `CREATE TABLE IF NOT EXISTS hw_wallets(addr TEXT PRIMARY KEY, kind TEXT, acct TEXT, at INTEGER)`,
  `CREATE INDEX IF NOT EXISTS hw_wallets_acct ON hw_wallets(acct)`,
  `CREATE TABLE IF NOT EXISTS hw_challenges(nonce TEXT PRIMARY KEY, kind TEXT, addr TEXT, message TEXT, expires INTEGER)`,
  `CREATE TABLE IF NOT EXISTS hw_sessions(id TEXT PRIMARY KEY, acct TEXT, expires INTEGER)`
];
var ready;
function prepareDatabase(db) {
  ready ||= db.batch(SCHEMA.map((sql) => db.prepare(sql))).catch((error) => {
    ready = null;
    throw error;
  });
  return ready;
}
var all = async (db, sql, ...args) => (await db.prepare(sql).bind(...args).all()).results;
var one = (db, sql, ...args) => db.prepare(sql).bind(...args).first();
var run = async (db, sql, ...args) => (await db.prepare(sql).bind(...args).run()).meta.changes;
async function readMeta(db, key) {
  const row = await one(db, `SELECT v FROM hw_meta WHERE k=?`, key);
  return row ? JSON.parse(row.v) : null;
}
var writeMeta = (db, key, value) => run(
  db,
  `INSERT INTO hw_meta(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v`,
  key,
  JSON.stringify(value)
);
var creditStatement = (db, account, chain, micro) => db.prepare(
  `INSERT INTO hw_balances(acct,chain,amt) VALUES(?,?,?) ON CONFLICT(acct,chain) DO UPDATE SET amt=amt+excluded.amt`
).bind(account, chain, micro);

// src/worker/http.js
var HttpError = class extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
};
function check(condition, message, status) {
  if (!condition) throw new HttpError(message, status);
}
var API_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization,content-type,x-admin-key",
  "access-control-allow-methods": "GET,POST,OPTIONS"
};
var json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: API_HEADERS });
var now = () => Math.floor(Date.now() / 1e3);

// src/worker/auth.js
var SESSION_SECONDS = 30 * 24 * 3600;
var TOKEN = /^[0-9a-f]{48}$/;
var accountIdOf = (hash) => hash.slice(0, 24);
async function identify(db, request) {
  const token = (request.headers.get("authorization") || "").replace(/^Bearer /, "");
  if (!TOKEN.test(token)) return null;
  const hash = await sha256Hex(fromHex(token));
  return one(
    db,
    `SELECT a.id,a.name,a.seen,NULL AS session FROM hw_accounts a WHERE a.id=?
     UNION ALL
     SELECT a.id,a.name,a.seen,s.id FROM hw_sessions s JOIN hw_accounts a ON a.id=s.acct WHERE s.id=? AND s.expires>?
     LIMIT 1`,
    accountIdOf(hash),
    hash,
    now()
  );
}
function requireAccount(account) {
  check(account, "Create an account first with POST /api/account.", 401);
  return account;
}
async function createAccount(db) {
  const token = randomHex(24);
  const id = accountIdOf(await sha256Hex(fromHex(token)));
  const name = `Trader ${id.slice(0, 4).toUpperCase()}`;
  await db.batch([
    db.prepare(`INSERT INTO hw_accounts(id,name,at,seen) VALUES(?,?,?,?)`).bind(id, name, now(), now()),
    ...Object.entries(START_BALANCES).map(
      ([chain, coins]) => creditStatement(db, id, chain, Math.round(coins * MICRO))
    )
  ]);
  return { id, name, token };
}
async function openSession(db, accountId) {
  const token = randomHex(24);
  await run(
    db,
    `INSERT INTO hw_sessions(id,acct,expires) VALUES(?,?,?)`,
    await sha256Hex(fromHex(token)),
    accountId,
    now() + SESSION_SECONDS
  );
  return token;
}
var closeSession = (db, sessionId) => run(db, `DELETE FROM hw_sessions WHERE id=? OR expires<?`, sessionId, now());
var markSeen = (db, accountId) => run(db, `UPDATE hw_accounts SET seen=? WHERE id=?`, now(), accountId);

// src/worker/prices.js
var SAVED = {
  p: { BTC: 48724, ETH: 1560, SOL: 59.9, BNB: 463, AVAX: 5.6, SUI: 0.56 },
  at: 1798531200
  // 29 December 2026
};
var COINS = Object.keys(SAVED.p);
var TTL_MS = 6e4;
var toUsd = (micro, chain, prices) => micro / MICRO * prices[CHAINS[chain].coin];
var fromUsd = (usd, chain, prices) => Math.floor(usd / prices[CHAINS[chain].coin] * MICRO);
async function getJson(url) {
  const response = await fetch(url, {
    headers: { accept: "application/json", "user-agent": "splyce" },
    signal: AbortSignal.timeout(2500)
  });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.json();
}
var SOURCES = [
  async function coingecko() {
    const ids = {
      BTC: "bitcoin",
      ETH: "ethereum",
      SOL: "solana",
      BNB: "binancecoin",
      AVAX: "avalanche-2",
      SUI: "sui"
    };
    const data = await getJson(
      `https://api.coingecko.com/api/v3/simple/price?vs_currencies=usd&ids=${Object.values(ids).join(",")}`
    );
    return Object.fromEntries(COINS.map((coin) => [coin, Number(data[ids[coin]]?.usd)]));
  },
  async function binance() {
    const symbols = encodeURIComponent(JSON.stringify(COINS.map((coin) => coin + "USDT")));
    const data = await getJson(`https://data-api.binance.vision/api/v3/ticker/price?symbols=${symbols}`);
    return Object.fromEntries(data.map((row) => [row.symbol.slice(0, -4), Number(row.price)]));
  },
  async function coinbase() {
    const entries = COINS.map(async (coin) => {
      const { data } = await getJson(`https://api.coinbase.com/v2/prices/${coin}-USD/spot`);
      return [coin, Number(data.amount)];
    });
    return Object.fromEntries(await Promise.all(entries));
  }
];
var memory;
async function getPrices(db) {
  if (memory && Date.now() - memory.readAt < TTL_MS) return memory;
  for (const source of SOURCES) {
    try {
      const p = await source();
      if (!COINS.every((coin) => p[coin] > 0)) continue;
      memory = { readAt: Date.now(), p, at: now(), live: true };
      await writeMeta(db, "prices", { p, at: memory.at });
      return memory;
    } catch {
    }
  }
  memory = { readAt: Date.now(), ...await readMeta(db, "prices") || SAVED, live: false };
  return memory;
}

// src/worker/bots.js
var BOOK_SIZE = 44;
var REFILL_BELOW = 34;
var ANCHORS = [
  ["base", "btc"],
  ["sol", "base"],
  ["btc", "eth"],
  ["eth", "bnb"],
  ["bnb", "sol"],
  ["btc", "arb"],
  ["rh", "eth"],
  ["arb", "rh"],
  ["bnb", "arb"],
  ["arb", "avax"],
  ["avax", "base"],
  ["sui", "bnb"],
  ["base", "sui"],
  ["eth", "base"],
  ["avax", "bnb"],
  ["sol", "btc"],
  ["arb", "eth"],
  ["base", "avax"]
];
var BUSY = ["btc", "eth", "sol", "base", "bnb", "arb", "rh", "sol", "eth"];
var pick = (list) => list[Math.floor(Math.random() * list.length)];
var aFewMinutesAgo = () => now() - Math.floor(Math.random() * 1500);
var anyMaker = () => ANCHORS.length + 1 + Math.floor(Math.random() * 40);
function offerStatement(db, { give, want, usd, prices, maker = anyMaker(), at = now() }) {
  const amount = fromUsd(usd, give, prices);
  return db.prepare(
    `INSERT INTO hw_offers(id,net,acct,name,addr,give,amt,left,want,min,bot,state,at)
       VALUES(?,'practice',?,?,NULL,?,?,?,?,0,1,'open',?)`
  ).bind(randomHex(6), `bot${maker}`, `Maker ${maker}`, give, amount, amount, want, at);
}
async function stockBook(db, prices) {
  const open = await all(
    db,
    `SELECT id,acct,give,want,left FROM hw_offers WHERE net='practice' AND state='open' AND bot=1 AND left>0`
  );
  const value = (offer) => toUsd(offer.left, offer.give, prices);
  const crumbs = open.filter((offer) => value(offer) < 40).slice(0, 40);
  if (crumbs.length > 9) {
    const marks = crumbs.map(() => "?").join();
    await run(db, `DELETE FROM hw_offers WHERE id IN (${marks})`, ...crumbs.map((offer) => offer.id));
  }
  const missing = ANCHORS.map(([give, want], i) => ({ give, want, maker: i + 1 })).filter(
    ({ give, want, maker }) => !open.some((o) => o.acct === `bot${maker}` && o.give === give && o.want === want && value(o) > 5e3)
  );
  const alive = open.filter((offer) => value(offer) > 60).length;
  if (alive >= REFILL_BELOW && !missing.length) return;
  const jobs = missing.map((anchor) => {
    const usd = 7e3 + Math.round(Math.random() * 500) * 10;
    return offerStatement(db, { ...anchor, usd, prices, at: aFewMinutesAgo() });
  });
  while (alive < REFILL_BELOW && alive + jobs.length < BOOK_SIZE) {
    const give = Math.random() < 0.7 ? pick(BUSY) : pick(CHAIN_KEYS);
    const want = Math.random() < 0.7 ? pick(BUSY) : pick(CHAIN_KEYS);
    if (give === want) continue;
    const usd = Math.round((120 + Math.random() ** 2.4 * 9e3) / 10) * 10;
    jobs.push(offerStatement(db, { give, want, usd, prices, at: aFewMinutesAgo() }));
  }
  await db.batch(jobs);
}
async function answerOffer(db, offer, prices) {
  const usd = toUsd(offer.left, offer.give, prices) * 1.02;
  const first = anyMaker();
  if (Math.random() < 0.5) {
    const direct = { give: offer.want, want: offer.give, usd, prices, maker: first };
    return db.batch([offerStatement(db, direct)]);
  }
  const middle = pick(CHAIN_KEYS.filter((key) => key !== offer.give && key !== offer.want));
  return db.batch([
    offerStatement(db, { give: middle, want: offer.give, usd, prices, maker: first }),
    offerStatement(db, { give: offer.want, want: middle, usd, prices, maker: first + 1 })
  ]);
}

// contracts/SplyceLock.json
var bytecode = "0x6080604052348015600f57600080fd5b50600080546001600160a01b03191633179055610aa2806100316000396000f3fe6080604052600436106100865760003560e01c806384cc9dfb1161005957806384cc9dfb146101225780639af1d35a146101425780639e93ad8e14610158578063e52253811461016e578063ed5e84371461018357600080fd5b8063017e7e581461008b57806326949984146100c85780637249fbb6146100ed57806379d801de1461010f575b600080fd5b34801561009757600080fd5b506000546100ab906001600160a01b031681565b6040516001600160a01b0390911681526020015b60405180910390f35b3480156100d457600080fd5b506100df6202a30081565b6040519081526020016100bf565b3480156100f957600080fd5b5061010d610108366004610958565b610251565b005b6100df61011d366004610971565b610354565b34801561012e57600080fd5b5061010d61013d3660046109d4565b6106ac565b34801561014e57600080fd5b506100df60015481565b34801561016457600080fd5b506100df6103e881565b34801561017a57600080fd5b5061010d6108a5565b34801561018f57600080fd5b506101fc61019e366004610958565b600260208190526000918252604090912080546001820154928201546003909201546001600160a01b0380831694600160a01b840467ffffffffffffffff1694600160e01b90940460ff16939116916001600160801b039091169086565b604080516001600160a01b03978816815267ffffffffffffffff909616602087015260ff90941693850193909352931660608301526001600160801b03909216608082015260a081019190915260c0016100bf565b60008181526002602052604090208054600160e01b900460ff166001146102a75760405162461bcd60e51b8152602060048201526005602482015264737461746560d81b60448201526064015b60405180910390fd5b8054600160a01b900467ffffffffffffffff164210156102f15760405162461bcd60e51b81526020600482015260056024820152646561726c7960d81b604482015260640161029e565b805460ff60e01b1916600360e01b17815560405182907ffe509803c09416b28ff3d8f690c8b0c61462a892c46d5430c8fb20abe472daf090600090a280546002820154610350916001600160a01b0316906001600160801b03166108c7565b5050565b6000803411801561036c57506001600160801b033411155b6103a15760405162461bcd60e51b8152602060048201526006602482015265185b5bdd5b9d60d21b604482015260640161029e565b6001600160a01b0383166103dc5760405162461bcd60e51b8152602060048201526002602482015261746f60f01b604482015260640161029e565b428267ffffffffffffffff1611801561040b57506103fd6202a30042610a0c565b8267ffffffffffffffff1611155b6104425760405162461bcd60e51b8152602060048201526008602482015267646561646c696e6560c01b604482015260640161029e565b60408051602081018790529081018590523360608201526001600160a01b03841660808201523460a082015267ffffffffffffffff831660c082015260e00160408051808303601f19018152918152815160209283012060008181526002909352912054909150600160e01b900460ff16156104e95760405162461bcd60e51b815260206004820152600660248201526565786973747360d01b604482015260640161029e565b6040518060c00160405280336001600160a01b031681526020018367ffffffffffffffff168152602001600160ff168152602001846001600160a01b03168152602001346001600160801b03168152602001858152506002600083815260200190815260200160002060008201518160000160006101000a8154816001600160a01b0302191690836001600160a01b0316021790555060208201518160000160146101000a81548167ffffffffffffffff021916908367ffffffffffffffff160217905550604082015181600001601c6101000a81548160ff021916908360ff16021790555060608201518160010160006101000a8154816001600160a01b0302191690836001600160a01b0316021790555060808201518160020160006101000a8154816001600160801b0302191690836001600160801b0316021790555060a082015181600301559050508385827f86cd8f6b2d0229c390cfdab26365f9df67cb0ea4a024ccfdbaa9cf08aa0bffe33387348860405161069c94939291906001600160a01b039485168152929093166020830152604082015267ffffffffffffffff91909116606082015260800190565b60405180910390a4949350505050565b60008281526002602052604090208054600160e01b900460ff166001146106fd5760405162461bcd60e51b8152602060048201526005602482015264737461746560d81b604482015260640161029e565b8054600160a01b900467ffffffffffffffff1642106107475760405162461bcd60e51b815260040161029e906020808252600490820152636c61746560e01b604082015260600190565b806003015460028360405160200161076191815260200190565b60408051601f198184030181529082905261077b91610a25565b602060405180830381855afa158015610798573d6000803e3d6000fd5b5050506040513d601f19601f820116820180604052508101906107bb9190610a54565b146107f15760405162461bcd60e51b81526020600482015260066024820152651cd958dc995d60d21b604482015260640161029e565b805460ff60e01b1916600160e11b1781556002810154600090610820906103e8906001600160801b0316610a6d565b905080600160008282546108349190610a0c565b909155505060405183815284907f38d6042dbdae8e73a7f6afbabd3fbe0873f9f5ed3cd71294591c3908c2e65fee9060200160405180910390a26001820154600283015461089f916001600160a01b03169061089a9084906001600160801b0316610a8f565b6108c7565b50505050565b6001805460009182905590546108c4906001600160a01b0316826108c7565b50565b6000826001600160a01b03168260405160006040518083038185875af1925050503d8060008114610914576040519150601f19603f3d011682016040523d82523d6000602084013e610919565b606091505b50509050806109535760405162461bcd60e51b815260040161029e906020808252600490820152631cd95b9960e21b604082015260600190565b505050565b60006020828403121561096a57600080fd5b5035919050565b6000806000806080858703121561098757600080fd5b843593506020850135925060408501356001600160a01b03811681146109ac57600080fd5b9150606085013567ffffffffffffffff811681146109c957600080fd5b939692955090935050565b600080604083850312156109e757600080fd5b50508035926020909101359150565b634e487b7160e01b600052601160045260246000fd5b80820180821115610a1f57610a1f6109f6565b92915050565b6000825160005b81811015610a465760208186018101518583015201610a2c565b506000920191825250919050565b600060208284031215610a6657600080fd5b5051919050565b600082610a8a57634e487b7160e01b600052601260045260246000fd5b500490565b81810381811115610a1f57610a1f6109f656";
var deployedBytecode = "0x6080604052600436106100865760003560e01c806384cc9dfb1161005957806384cc9dfb146101225780639af1d35a146101425780639e93ad8e14610158578063e52253811461016e578063ed5e84371461018357600080fd5b8063017e7e581461008b57806326949984146100c85780637249fbb6146100ed57806379d801de1461010f575b600080fd5b34801561009757600080fd5b506000546100ab906001600160a01b031681565b6040516001600160a01b0390911681526020015b60405180910390f35b3480156100d457600080fd5b506100df6202a30081565b6040519081526020016100bf565b3480156100f957600080fd5b5061010d610108366004610958565b610251565b005b6100df61011d366004610971565b610354565b34801561012e57600080fd5b5061010d61013d3660046109d4565b6106ac565b34801561014e57600080fd5b506100df60015481565b34801561016457600080fd5b506100df6103e881565b34801561017a57600080fd5b5061010d6108a5565b34801561018f57600080fd5b506101fc61019e366004610958565b600260208190526000918252604090912080546001820154928201546003909201546001600160a01b0380831694600160a01b840467ffffffffffffffff1694600160e01b90940460ff16939116916001600160801b039091169086565b604080516001600160a01b03978816815267ffffffffffffffff909616602087015260ff90941693850193909352931660608301526001600160801b03909216608082015260a081019190915260c0016100bf565b60008181526002602052604090208054600160e01b900460ff166001146102a75760405162461bcd60e51b8152602060048201526005602482015264737461746560d81b60448201526064015b60405180910390fd5b8054600160a01b900467ffffffffffffffff164210156102f15760405162461bcd60e51b81526020600482015260056024820152646561726c7960d81b604482015260640161029e565b805460ff60e01b1916600360e01b17815560405182907ffe509803c09416b28ff3d8f690c8b0c61462a892c46d5430c8fb20abe472daf090600090a280546002820154610350916001600160a01b0316906001600160801b03166108c7565b5050565b6000803411801561036c57506001600160801b033411155b6103a15760405162461bcd60e51b8152602060048201526006602482015265185b5bdd5b9d60d21b604482015260640161029e565b6001600160a01b0383166103dc5760405162461bcd60e51b8152602060048201526002602482015261746f60f01b604482015260640161029e565b428267ffffffffffffffff1611801561040b57506103fd6202a30042610a0c565b8267ffffffffffffffff1611155b6104425760405162461bcd60e51b8152602060048201526008602482015267646561646c696e6560c01b604482015260640161029e565b60408051602081018790529081018590523360608201526001600160a01b03841660808201523460a082015267ffffffffffffffff831660c082015260e00160408051808303601f19018152918152815160209283012060008181526002909352912054909150600160e01b900460ff16156104e95760405162461bcd60e51b815260206004820152600660248201526565786973747360d01b604482015260640161029e565b6040518060c00160405280336001600160a01b031681526020018367ffffffffffffffff168152602001600160ff168152602001846001600160a01b03168152602001346001600160801b03168152602001858152506002600083815260200190815260200160002060008201518160000160006101000a8154816001600160a01b0302191690836001600160a01b0316021790555060208201518160000160146101000a81548167ffffffffffffffff021916908367ffffffffffffffff160217905550604082015181600001601c6101000a81548160ff021916908360ff16021790555060608201518160010160006101000a8154816001600160a01b0302191690836001600160a01b0316021790555060808201518160020160006101000a8154816001600160801b0302191690836001600160801b0316021790555060a082015181600301559050508385827f86cd8f6b2d0229c390cfdab26365f9df67cb0ea4a024ccfdbaa9cf08aa0bffe33387348860405161069c94939291906001600160a01b039485168152929093166020830152604082015267ffffffffffffffff91909116606082015260800190565b60405180910390a4949350505050565b60008281526002602052604090208054600160e01b900460ff166001146106fd5760405162461bcd60e51b8152602060048201526005602482015264737461746560d81b604482015260640161029e565b8054600160a01b900467ffffffffffffffff1642106107475760405162461bcd60e51b815260040161029e906020808252600490820152636c61746560e01b604082015260600190565b806003015460028360405160200161076191815260200190565b60408051601f198184030181529082905261077b91610a25565b602060405180830381855afa158015610798573d6000803e3d6000fd5b5050506040513d601f19601f820116820180604052508101906107bb9190610a54565b146107f15760405162461bcd60e51b81526020600482015260066024820152651cd958dc995d60d21b604482015260640161029e565b805460ff60e01b1916600160e11b1781556002810154600090610820906103e8906001600160801b0316610a6d565b905080600160008282546108349190610a0c565b909155505060405183815284907f38d6042dbdae8e73a7f6afbabd3fbe0873f9f5ed3cd71294591c3908c2e65fee9060200160405180910390a26001820154600283015461089f916001600160a01b03169061089a9084906001600160801b0316610a8f565b6108c7565b50505050565b6001805460009182905590546108c4906001600160a01b0316826108c7565b50565b6000826001600160a01b03168260405160006040518083038185875af1925050503d8060008114610914576040519150601f19603f3d011682016040523d82523d6000602084013e610919565b606091505b50509050806109535760405162461bcd60e51b815260040161029e906020808252600490820152631cd95b9960e21b604082015260600190565b505050565b60006020828403121561096a57600080fd5b5035919050565b6000806000806080858703121561098757600080fd5b843593506020850135925060408501356001600160a01b03811681146109ac57600080fd5b9150606085013567ffffffffffffffff811681146109c957600080fd5b939692955090935050565b600080604083850312156109e757600080fd5b50508035926020909101359150565b634e487b7160e01b600052601160045260246000fd5b80820180821115610a1f57610a1f6109f6565b92915050565b6000825160005b81811015610a465760208186018101518583015201610a2c565b506000920191825250919050565b600060208284031215610a6657600080fd5b5051919050565b600082610a8a57634e487b7160e01b600052601260045260246000fd5b500490565b81810381811115610a1f57610a1f6109f656";
var selectors = {
  FEE_DIVISOR: "0x9e93ad8e",
  MAX_TIME: "0x26949984",
  claim: "0x84cc9dfb",
  collect: "0xe5225381",
  feeTo: "0x017e7e58",
  fees: "0x9af1d35a",
  lock: "0x79d801de",
  locks: "0xed5e8437",
  refund: "0x7249fbb6"
};
var topics = {
  Claimed: "0x38d6042dbdae8e73a7f6afbabd3fbe0873f9f5ed3cd71294591c3908c2e65fee",
  Locked: "0x86cd8f6b2d0229c390cfdab26365f9df67cb0ea4a024ccfdbaa9cf08aa0bffe3",
  Refunded: "0xfe509803c09416b28ff3d8f690c8b0c61462a892c46d5430c8fb20abe472daf0"
};

// src/worker/evm.js
var LOCK = {
  creationCode: bytecode,
  runtimeCode: deployedBytecode,
  lockedTopic: topics.Locked,
  claimedTopic: topics.Claimed,
  locksSelector: selectors.locks
};
var LOCK_STATE = { none: 0, locked: 1, claimed: 2, refunded: 3 };
async function rpc(env, chain, method, params) {
  const url = env[`RPC_${chain.toUpperCase()}`] || CHAINS[chain].test.rpc;
  let answer2;
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: AbortSignal.timeout(8e3)
    });
    answer2 = await response.json();
  } catch {
    answer2 = {};
  }
  if (answer2.error || !("result" in answer2)) {
    throw new HttpError(`${CHAINS[chain].test.name} did not answer. Try again in a moment.`, 502);
  }
  return answer2.result;
}
var word = (data, i) => data.slice(2 + i * 64, 66 + i * 64);
var uint = (hex) => BigInt("0x" + hex);
var address = (hex) => "0x" + hex.slice(24);
var microToWei = (micro) => BigInt(micro) * 10n ** 12n;
var weiToMicro = (wei) => Number(BigInt(wei) / 10n ** 12n);
async function contractsByChain(db) {
  const rows = await all(db, `SELECT chain,addr FROM hw_contracts`);
  return Object.fromEntries(rows.map((row) => [row.chain, row.addr]));
}
async function readLock(env, contractAddress, ring, leg, tx) {
  const receipt = await rpc(env, leg.chain, "eth_getTransactionReceipt", [tx]);
  if (!receipt) return null;
  check(receipt.status === "0x1", "That transaction failed onchain. Nothing was locked.");
  const log = receipt.logs.find(
    (entry) => entry.address.toLowerCase() === contractAddress && entry.topics[0] === LOCK.lockedTopic && entry.topics[2] === "0x" + ring.id.padEnd(64, "0") && entry.topics[3] === "0x" + ring.hash
  );
  check(log, "That transaction is not a lock for this swap.");
  check(
    address(word(log.data, 0)) === leg.addr && address(word(log.data, 1)) === leg.to_addr && uint(word(log.data, 2)) === microToWei(leg.amt) && Number(uint(word(log.data, 3))) === leg.deadline,
    "The lock does not match the agreed amount, address or deadline."
  );
  const block = Number(receipt.blockNumber);
  const tip = Number(await rpc(env, leg.chain, "eth_blockNumber", []));
  return tip - block < CHAINS[leg.chain].test.conf ? null : { lockId: log.topics[1], block };
}
async function lockState(env, contractAddress, leg) {
  const data = LOCK.locksSelector + leg.lock_id.slice(2);
  const result = await rpc(env, leg.chain, "eth_call", [{ to: contractAddress, data }, "latest"]);
  return Number(uint(word(result, 2)));
}
async function readClaim(env, contractAddress, leg) {
  const [log] = await rpc(env, leg.chain, "eth_getLogs", [
    {
      address: contractAddress,
      topics: [LOCK.claimedTopic, leg.lock_id],
      fromBlock: "0x" + leg.due.toString(16),
      toBlock: "latest"
    }
  ]);
  return log ? { tx: log.transactionHash, secret: word(log.data, 0) } : null;
}

// src/worker/book.js
var ONLINE_SECONDS = 120;
var CACHE_MS = 3e3;
var smallestOffer = (net) => net === "practice" ? 20 : 0.05;
var openOffers = (db, net, limit = 400) => all(
  db,
  `SELECT o.id,o.acct,o.name,o.addr,o.give,o.left,o.want,o.min,o.bot,o.at
     FROM hw_offers o LEFT JOIN hw_accounts a ON a.id=o.acct
     WHERE o.net=? AND o.state='open' AND o.left>0 AND (o.bot=1 OR a.seen>?)
     ORDER BY o.at DESC LIMIT ?`,
  net,
  now() - ONLINE_SECONDS,
  limit
);
var cache = {};
var bookChanged = () => {
  cache = {};
};
async function publicState(db, net, prices) {
  const hit = cache[net];
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.state;
  if (net === "practice") await stockBook(db, prices);
  const [offers, feed, stat, contracts, site] = await Promise.all([
    openOffers(db, net, 200),
    all(
      db,
      `SELECT id,hash,n,usd,t0,done,(SELECT group_concat(chain) FROM hw_legs WHERE ring=hw_rings.id) chains
       FROM hw_rings WHERE net=? AND state='done' ORDER BY done DESC LIMIT 6`,
      net
    ),
    one(db, `SELECT n,usd,secs FROM hw_stats WHERE net=?`, net),
    contractsByChain(db),
    readMeta(db, "site")
  ]);
  for (const swap of feed) swap.chains = swap.chains.split(",");
  const state = {
    offers,
    feed,
    stat: stat ? { n: stat.n, usd: stat.usd, secs: stat.secs / stat.n } : { n: 0, usd: 0, secs: 0 },
    contracts,
    site: site || {}
  };
  cache[net] = { at: Date.now(), state };
  return state;
}

// src/worker/matching.js
var MAX_PEOPLE = 4;
var MAX_ROUTES = 4;
var BRANCHES_PER_CHAIN = 3;
function respectsLimit(order, prices) {
  if (!order.min) return true;
  const rate = prices[CHAINS[order.give].coin] / prices[CHAINS[order.want].coin];
  return rate * (1 - 1 / FEE_DIVISOR) >= order.min;
}
function findRings(order, book, prices, smallest) {
  if (!respectsLimit(order, prices)) return [];
  const value = (offer) => toUsd(offer.left, offer.give, prices);
  const byWanted = {};
  for (const offer of book) {
    const usable = offer.acct !== order.acct && offer.id !== order.id && value(offer) >= smallest && respectsLimit(offer, prices);
    if (usable) (byWanted[offer.want] ||= []).push(offer);
  }
  for (const offers of Object.values(byWanted)) offers.sort((a, b) => value(b) - value(a));
  const target = toUsd(order.amt, order.give, prices);
  const rings = [];
  const walk = (path, usd) => {
    const coinToPlace = path.length ? path.at(-1).give : order.give;
    const tried = {};
    for (const offer of byWanted[coinToPlace] || []) {
      if (offer.give === order.give || path.some((x) => x.acct === offer.acct || x.give === offer.give))
        continue;
      tried[offer.give] = (tried[offer.give] || 0) + 1;
      if (tried[offer.give] > BRANCHES_PER_CHAIN) continue;
      const offers = [...path, offer];
      const usable = Math.min(usd, value(offer));
      if (offer.give === order.want) rings.push({ offers, usd: usable, fill: usable / target });
      else if (offers.length < MAX_PEOPLE - 1) walk(offers, usable);
    }
  };
  walk([], target);
  return rank(rings, order);
}
function rank(rings, order) {
  const picked = (ring) => order.prefer && ring.offers.length === 1 && ring.offers[0].id === order.prefer;
  const score = (ring) => (picked(ring) ? 1e4 : 0) + Math.round(Math.min(ring.fill, 1) * 20) * 10 - ring.offers.length;
  rings.sort((a, b) => score(b) - score(a) || b.usd - a.usd);
  const smallestFill = Math.min(1, rings[0]?.fill || 0) * 0.4;
  const seen = /* @__PURE__ */ new Set();
  return rings.filter((ring) => {
    const chains = ring.offers.map((offer) => offer.give).join();
    if (ring.fill < smallestFill || seen.has(chains)) return false;
    return seen.add(chains);
  }).slice(0, MAX_ROUTES);
}
function describeRing(order, ring, prices) {
  const people = [order, ...ring.offers];
  const n = people.length;
  const waits = people.map((person) => CHAINS[person.give].secs);
  return {
    key: ring.offers.map((offer) => offer.id).join("."),
    n,
    usd: ring.usd,
    fill: Math.min(1, ring.fill),
    secs: waits.reduce((a, b) => a + b, 0) + Math.max(...waits),
    legs: people.map((person, i) => ({
      chain: person.give,
      amt: i === 0 && ring.fill >= 0.9999 ? order.amt : Math.min(fromUsd(ring.usd, person.give, prices), i ? person.left : order.amt),
      name: i ? person.name : "You",
      to: (i + 1) % n ? people[i + 1].name : "You",
      bot: person.bot || 0
    }))
  };
}
function formsRing(people, prices) {
  return people.every((person, i) => people[(i + 1) % people.length].want === person.give) && new Set(people.map((person) => person.acct)).size === people.length && people.every((person) => respectsLimit(person, prices));
}

// src/worker/rings.js
var LOCK_WINDOW = 600;
var isOver = (ring) => ["done", "refunded", "cancelled"].includes(ring.state);
async function loadRing(db, id) {
  const ring = await one(db, `SELECT * FROM hw_rings WHERE id=?`, id);
  check(ring, "This swap does not exist.", 404);
  ring.legs = await all(db, `SELECT * FROM hw_legs WHERE ring=? ORDER BY i`, id);
  return ring;
}
async function moveRing(db, ring, from, to, fields = {}) {
  const names = Object.keys(fields);
  const changed = await run(
    db,
    `UPDATE hw_rings SET state=?${names.map((name) => `,${name}=?`).join("")} WHERE id=? AND state=?`,
    to,
    ...Object.values(fields),
    ring.id,
    from
  );
  if (changed) Object.assign(ring, fields, { state: to });
  return changed > 0;
}
async function moveLeg(db, leg, from, to, fields = {}) {
  const names = Object.keys(fields);
  const changed = await run(
    db,
    `UPDATE hw_legs SET state=?${names.map((name) => `,${name}=?`).join("")} WHERE ring=? AND i=? AND state=?`,
    to,
    ...Object.values(fields),
    leg.ring,
    leg.i,
    from
  );
  if (changed) Object.assign(leg, fields, { state: to });
  return changed > 0;
}
async function scheduleLeg(db, leg, due) {
  leg.due = due;
  await run(db, `UPDATE hw_legs SET due=? WHERE ring=? AND i=?`, due, leg.ring, leg.i);
}
async function releaseOffers(db, ring) {
  const missing = ring.legs.find((leg) => leg.state === "wait");
  for (const leg of ring.legs) {
    if (!leg.offer) continue;
    if (leg === missing && !leg.bot) {
      await run(db, `UPDATE hw_offers SET state='cancelled',left=0 WHERE id=?`, leg.offer);
    } else {
      await run(db, `UPDATE hw_offers SET left=left+? WHERE id=? AND state='open'`, leg.amt, leg.offer);
    }
  }
}
async function payLeg(db, leg) {
  const moved = await moveLeg(db, leg, "locked", "claimed");
  if (moved && !leg.to_bot) await creditStatement(db, leg.to_acct, leg.chain, afterFee(leg.amt)).run();
}
async function settle(db, ring, at) {
  bookChanged();
  if (!await moveRing(db, ring, "claiming", "done", { done: at })) return;
  await run(
    db,
    `INSERT INTO hw_stats VALUES(?,1,?,?)
     ON CONFLICT(net) DO UPDATE SET n=n+1,usd=usd+excluded.usd,secs=secs+excluded.secs`,
    ring.net,
    ring.usd,
    at - ring.t0
  );
}
async function advance(db, ring) {
  if (!isOver(ring)) await (ring.net === "testnet" ? advanceTestnet(db, ring) : advancePractice(db, ring));
  return ring;
}
async function advanceTestnet(db, ring) {
  const time = now();
  const anyLocked = () => ring.legs.some((leg) => leg.state === "locked");
  if (ring.state === "locking") {
    const next = ring.legs.findIndex((leg) => leg.state === "wait");
    if (next < 0) {
      await moveRing(db, ring, "locking", "ready");
    } else if (time > ring.t0 + (next + 1) * STEP_SECONDS) {
      const to = anyLocked() ? "refunding" : "refunded";
      if (await moveRing(db, ring, "locking", to, { done: time })) await releaseOffers(db, ring);
    }
  }
  if (ring.state === "ready" && time >= ring.legs.at(-1).deadline) {
    await moveRing(db, ring, "ready", "refunding");
  }
  if (ring.state === "refunding" && !anyLocked()) {
    await moveRing(db, ring, "refunding", "refunded", { done: time });
  }
  if (ring.state === "claiming" && !anyLocked()) await settle(db, ring, time);
}
async function advancePractice(db, ring) {
  const ms = Date.now();
  const time = now();
  if (ring.state === "locking") {
    for (const leg of ring.legs) {
      if (leg.state !== "wait") continue;
      const absent = ring.noshow && leg.i === ring.n - 1;
      if (!leg.bot || absent || !leg.due || ms < leg.due) break;
      const next = ring.legs[leg.i + 1];
      if (await moveLeg(db, leg, "wait", "locked") && next?.bot) {
        await scheduleLeg(db, next, leg.due + 1100 + Math.floor(Math.random() * 1300));
      }
    }
    if (ring.legs.every((leg) => leg.state === "locked")) {
      await moveRing(db, ring, "locking", "ready", { expire: time + LOCK_WINDOW });
    }
  }
  const late = ["locking", "ready"].includes(ring.state) && time > ring.expire;
  if (late && await moveRing(db, ring, ring.state, "refunded", { done: time })) {
    await releaseOffers(db, ring);
    for (const leg of ring.legs) {
      if (leg.state !== "locked") continue;
      const moved = await moveLeg(db, leg, "locked", "refunded");
      if (moved && !leg.bot) await creditStatement(db, leg.acct, leg.chain, leg.amt).run();
    }
  }
  if (ring.state === "claiming") {
    for (let i = ring.n - 2; i >= 0; i--) {
      const leg = ring.legs[i];
      if (leg.state !== "locked") continue;
      if (ms < leg.due) break;
      await payLeg(db, leg);
    }
    if (ring.legs.every((leg) => leg.state === "claimed")) await settle(db, ring, time);
  }
}
function viewRing(ring, accountId) {
  return {
    id: ring.id,
    net: ring.net,
    state: ring.state,
    hash: ring.hash,
    secret: ["claiming", "done"].includes(ring.state) ? ring.secret : null,
    n: ring.n,
    usd: ring.usd,
    t0: ring.t0,
    expire: ring.expire,
    done: ring.done,
    noshow: !!ring.noshow,
    you: accountId ? ring.legs.findIndex((leg) => leg.acct === accountId) : -1,
    legs: ring.legs.map((leg) => ({
      i: leg.i,
      chain: leg.chain,
      amt: leg.amt,
      name: leg.name,
      to: leg.to_name,
      addr: leg.addr,
      to_addr: leg.to_addr,
      bot: leg.bot,
      state: leg.state,
      deadline: leg.deadline,
      lock_id: leg.lock_id,
      lock_tx: leg.lock_tx,
      end_tx: leg.end_tx
    }))
  };
}

// src/worker/routes/account.js
var HISTORY = 8;
var NOTICE_SECONDS = 5;
var ANSWER_SECONDS = 8;
async function postAccount({ db }) {
  const { token, name } = await createAccount(db);
  return json({ token, name });
}
async function postSessionEnd({ db, account }) {
  if (account?.session) await closeSession(db, account.session);
  return json({ ok: true });
}
async function getState({ db, net, account }) {
  const prices = await getPrices(db);
  const shared = await publicState(db, net, prices.p);
  const state = {
    prices: prices.p,
    price_at: prices.at,
    price_live: prices.live,
    now: now(),
    ...shared,
    offers: shared.offers.map(({ acct, addr: _addr, ...offer }) => ({
      ...offer,
      mine: !!account && acct === account.id
    }))
  };
  if (account) state.me = await personalState(db, net, account, prices.p);
  return json(state);
}
async function personalState(db, net, account, prices) {
  const [balances, offers, rings, wallets] = await Promise.all([
    all(db, `SELECT chain,amt FROM hw_balances WHERE acct=?`, account.id),
    all(
      db,
      `SELECT id,give,amt,left,want,min,at FROM hw_offers
       WHERE acct=? AND net=? AND state='open' AND left>0 ORDER BY at DESC`,
      account.id,
      net
    ),
    all(
      db,
      `SELECT r.* FROM hw_legs l JOIN hw_rings r ON r.id=l.ring
       WHERE l.acct=? AND r.net=? ORDER BY r.t0 DESC, r.rowid DESC LIMIT ${HISTORY}`,
      account.id,
      net
    ),
    all(db, `SELECT kind,addr FROM hw_wallets WHERE acct=? ORDER BY at`, account.id)
  ]);
  if (offers.length) {
    if (now() - (account.seen || 0) > 30) await markSeen(db, account.id);
    await matchOffers(db, net, account, offers, prices);
  }
  return {
    name: account.name,
    session: !!account.session,
    wallets,
    balances: Object.fromEntries(balances.map((row) => [row.chain, row.amt])),
    offers,
    rings: await withLegs(db, rings, account.id)
  };
}
async function withLegs(db, rings, accountId) {
  if (!rings.length) return [];
  const marks = rings.map(() => "?").join();
  const legs = await all(
    db,
    `SELECT * FROM hw_legs WHERE ring IN (${marks}) ORDER BY i`,
    ...rings.map((ring) => ring.id)
  );
  const views = [];
  for (const ring of rings) {
    ring.legs = legs.filter((leg) => leg.ring === ring.id);
    views.push(viewRing(await advance(db, ring), accountId));
  }
  return views;
}
async function matchOffers(db, net, account, offers, prices) {
  let book = await openOffers(db, net);
  for (const offer of offers) {
    const age = now() - offer.at;
    offer.match = null;
    if (net === "practice" && age < NOTICE_SECONDS) continue;
    const order = { ...offer, amt: offer.left, acct: account.id };
    let [best] = findRings(order, book, prices, smallestOffer(net));
    const waitedEnough = net === "practice" && age > ANSWER_SECONDS && toUsd(offer.left, offer.give, prices) >= smallestOffer(net) && respectsLimit(order, prices);
    if (!best && waitedEnough) {
      await answerOffer(db, offer, prices);
      bookChanged();
      book = await openOffers(db, net);
      [best] = findRings(order, book, prices, smallestOffer(net));
    }
    if (best) offer.match = { n: best.offers.length + 1, fill: Math.min(1, best.fill) };
  }
}
var getChains = () => json({
  chains: CHAIN_KEYS.map((key) => ({
    key,
    name: CHAINS[key].name,
    coin: CHAINS[key].coin,
    testnet: CHAINS[key].test ? { id: CHAINS[key].test.id, name: CHAINS[key].test.name } : null
  }))
});

// src/worker/routes/admin.js
async function sameText(a, b) {
  const digest = async (text4) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text4)));
  const [x, y] = await Promise.all([digest(a), digest(b)]);
  return x.reduce((diff, byte, i) => diff | byte ^ y[i], 0) === 0;
}
async function requireAdmin({ env, request }) {
  check(env.ADMIN_KEY, "Add a secret named ADMIN_KEY in the Worker settings first.", 403);
  const key = request.headers.get("x-admin-key") || "";
  check(await sameText(key, env.ADMIN_KEY), "Wrong admin key.", 403);
}
async function postAdminLoad(context) {
  await requireAdmin(context);
  const { db } = context;
  return json({
    contracts: await contractsByChain(db),
    site: await readMeta(db, "site") || {},
    chains: Object.fromEntries(
      TESTNET_KEYS.map((key) => [key, { ...CHAINS[key].test, coin: CHAINS[key].coin }])
    ),
    code: LOCK.creationCode
  });
}
var text = (value, limit) => String(value || "").trim().slice(0, limit);
function link(value) {
  const url = text(value, 300);
  check(!url || /^https:\/\//.test(url), "Links must start with https://");
  return url;
}
async function postAdminSite(context) {
  await requireAdmin(context);
  const { db, input } = context;
  const github = link(input.github);
  check(
    !github || /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/?$/.test(github),
    "Paste the link of a GitHub repository."
  );
  await writeMeta(db, "site", {
    ca: text(input.ca, 100),
    token_chain: text(input.token_chain, 40),
    buy: link(input.buy),
    x: link(input.x),
    tg: link(input.tg),
    github: github.replace(/\/$/, "")
  });
  bookChanged();
  return json({ ok: true });
}
async function postAdminContract(context) {
  await requireAdmin(context);
  const { db, env, input } = context;
  check(CHAINS[input.chain]?.test && /^0x[0-9a-f]{40}$/i.test(input.addr || ""), "Unknown chain or address.");
  const code = await rpc(env, input.chain, "eth_getCode", [input.addr, "latest"]);
  check(
    code === LOCK.runtimeCode,
    "The code at this address is not the Splyce lock. Wait a few seconds and try again."
  );
  await run(
    db,
    `INSERT INTO hw_contracts(chain,addr,tx,at) VALUES(?,?,?,?)
     ON CONFLICT(chain) DO UPDATE SET addr=excluded.addr,tx=excluded.tx,at=excluded.at`,
    input.chain,
    input.addr.toLowerCase(),
    String(input.tx || ""),
    now()
  );
  bookChanged();
  return json({ ok: true });
}

// src/worker/orders.js
var SMALLEST_USD = { practice: 20, testnet: 0.05 };
var LARGEST_USD = 1e6;
async function readOrder(db, input, { net, prices, account, commit = false }) {
  const { give, want } = input;
  check(CHAINS[give] && CHAINS[want], "Pick a coin to give and a coin to receive.");
  check(give !== want, "Pick two different chains.");
  const amt = Math.round(Number(input.amt) * MICRO);
  check(Number.isSafeInteger(amt) && amt > 0, "Enter an amount.");
  const usd = toUsd(amt, give, prices);
  check(usd >= SMALLEST_USD[net], `The smallest swap is $${SMALLEST_USD[net]}.`);
  check(usd <= LARGEST_USD, "The largest swap is $1,000,000.");
  let addr = null;
  if (net === "testnet") {
    const contracts = await contractsByChain(db);
    for (const key of [give, want]) {
      check(contracts[key], `${CHAINS[key].test?.name || CHAINS[key].name} is not open on testnet yet.`);
    }
    if (commit) {
      check(/^0x[0-9a-f]{40}$/i.test(input.addr || ""), "Connect a wallet first.");
      addr = input.addr.toLowerCase();
    }
  } else if (commit) {
    const balance = await one(db, `SELECT amt FROM hw_balances WHERE acct=? AND chain=?`, account.id, give);
    check((balance?.amt || 0) >= amt, `You do not have enough ${CHAINS[give].coin} on ${CHAINS[give].name}.`);
  }
  return {
    give,
    want,
    amt,
    min: Number(input.min) > 0 ? Number(input.min) : 0,
    acct: account?.id || "you",
    name: "You",
    addr,
    id: input.offer,
    prefer: input.prefer
  };
}

// src/worker/routes/offers.js
var MAX_OPEN_OFFERS = 8;
async function quote({ db, net, account, input }) {
  const { p: prices } = await getPrices(db);
  const order = await readOrder(db, input, { net, prices, account });
  if (net === "practice") await publicState(db, net, prices);
  const rings = findRings(order, await openOffers(db, net), prices, smallestOffer(net));
  const usd = toUsd(order.amt, order.give, prices);
  return json({
    usd,
    rings: rings.map((ring) => describeRing(order, ring, prices)),
    market: afterFee(fromUsd(usd, order.want, prices))
  });
}
async function postOffer({ db, net, account, input }) {
  requireAccount(account);
  const { p: prices } = await getPrices(db);
  const order = await readOrder(db, input, { net, prices, account, commit: true });
  const { n } = await one(
    db,
    `SELECT COUNT(*) n FROM hw_offers WHERE acct=? AND state='open' AND left>0`,
    account.id
  );
  check(n < MAX_OPEN_OFFERS, `You have ${MAX_OPEN_OFFERS} open offers. Cancel one to post another.`);
  const id = randomHex(6);
  await run(
    db,
    `INSERT INTO hw_offers(id,net,acct,name,addr,give,amt,left,want,min,bot,state,at)
     VALUES(?,?,?,?,?,?,?,?,?,?,0,'open',?)`,
    id,
    net,
    account.id,
    account.name,
    order.addr,
    order.give,
    order.amt,
    order.amt,
    order.want,
    order.min,
    now()
  );
  await markSeen(db, account.id);
  bookChanged();
  return json({ id });
}
async function postOfferCancel({ db, account, input }) {
  requireAccount(account);
  const cancelled = await run(
    db,
    `UPDATE hw_offers SET state='cancelled',left=0 WHERE id=? AND acct=? AND state='open'`,
    String(input.id),
    account.id
  );
  check(cancelled, "That offer is already closed.", 409);
  bookChanged();
  return json({ ok: true });
}

// src/worker/routes/rings.js
var TAKEN = "An offer in this ring was just taken. Here is a new quote.";
var PERSON_WINDOW = 120;
var NO_SHOW_WINDOW = 14;
var HASH = /^[0-9a-f]{64}$/;
var RING_KEY = /^[0-9a-f]{12}(\.[0-9a-f]{12}){0,2}$/;
async function postRing({ db, net, account, input }) {
  requireAccount(account);
  check(HASH.test(input.hash || ""), "Send a SHA-256 hash of your secret (64 hex characters).");
  const reused = await one(db, `SELECT id FROM hw_rings WHERE hash=?`, input.hash);
  check(!reused, "This hash was already used. Generate a new secret.");
  check(RING_KEY.test(input.key || ""), "Pick a ring from a fresh quote.");
  const { p: prices } = await getPrices(db);
  const order = await readOrder(db, input, { net, prices, account, commit: true });
  const book = await openOffers(db, net);
  const offers = input.key.split(".").map((id2) => book.find((offer) => offer.id === id2));
  check(offers.every(Boolean), TAKEN, 409);
  const people = [order, ...offers];
  check(formsRing(people, prices), "These offers no longer form a ring. Here is a new quote.", 409);
  const usd = Math.min(...people.map((person) => toUsd(person.left ?? person.amt, person.give, prices)));
  const fill = usd / toUsd(order.amt, order.give, prices);
  const { legs } = describeRing(order, { offers, usd, fill }, prices);
  check(
    legs.every((leg) => leg.amt > 0),
    "The amount is too small for this ring."
  );
  const ownOffer = input.offer ? await one(
    db,
    `SELECT id FROM hw_offers WHERE id=? AND acct=? AND state='open'`,
    String(input.offer),
    account.id
  ) : null;
  const id = randomHex(16);
  const start = now();
  const n = people.length;
  const nameOf = (i) => i ? people[i].name : account.name;
  const reserve = (offerId, amount) => db.prepare(`UPDATE hw_offers SET left=left-? WHERE id=?`).bind(amount, offerId);
  try {
    await db.batch([
      ...offers.map((offer, k) => reserve(offer.id, legs[k + 1].amt)),
      ...ownOffer ? [reserve(ownOffer.id, legs[0].amt)] : [],
      db.prepare(
        `INSERT INTO hw_rings(id,net,hash,state,n,usd,t0,expire,noshow,offer) VALUES(?,?,?,'locking',?,?,?,?,?,?)`
      ).bind(
        id,
        net,
        input.hash,
        n,
        usd,
        start,
        start + LOCK_WINDOW,
        net === "practice" && input.noshow ? 1 : 0,
        ownOffer?.id || null
      ),
      ...people.map((person, i) => {
        const next = (i + 1) % n;
        return db.prepare(
          `INSERT INTO hw_legs(ring,i,chain,amt,acct,name,addr,to_acct,to_name,to_addr,offer,bot,to_bot,state,deadline)
             VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,'wait',?)`
        ).bind(
          id,
          i,
          person.give,
          legs[i].amt,
          person.acct,
          nameOf(i),
          person.addr || null,
          people[next].acct,
          nameOf(next),
          people[next].addr || null,
          i ? person.id : ownOffer?.id || null,
          person.bot || 0,
          people[next].bot || 0,
          start + (2 * n - i) * STEP_SECONDS
        );
      })
    ]);
  } catch (error) {
    if (/CHECK/i.test(String(error))) throw new HttpError(TAKEN, 409);
    throw error;
  }
  bookChanged();
  return json(viewRing(await loadRing(db, id), account.id));
}
async function getRing({ db, account, id }) {
  return json(viewRing(await advance(db, await loadRing(db, id)), account?.id));
}
async function ownRing({ db, account, input }) {
  requireAccount(account);
  const ring = await advance(db, await loadRing(db, String(input.ring)));
  const leg = ring.legs.find((x) => x.acct === account.id);
  check(leg, "You are not part of this swap.", 403);
  return { ring, leg };
}
async function postLock(context) {
  const { db, env, account, input } = context;
  const { ring, leg } = await ownRing(context);
  check(ring.state === "locking", "This swap is no longer waiting for locks.", 409);
  check(leg.state === "wait", "Your coins are already locked.", 409);
  check(
    ring.legs.slice(0, leg.i).every((x) => x.state === "locked"),
    "Wait for the person before you to lock first.",
    409
  );
  if (ring.net === "practice") {
    await lockPractice(db, ring, leg);
  } else {
    check(/^0x[0-9a-f]{64}$/i.test(input.tx || ""), "Send the transaction hash of your lock.");
    const contracts = await contractsByChain(db);
    const lock = await readLock(env, contracts[leg.chain], ring, leg, input.tx);
    if (!lock) return json({ pending: true });
    await moveLeg(db, leg, "wait", "locked", {
      lock_id: lock.lockId,
      lock_tx: input.tx.toLowerCase(),
      due: lock.block
    });
  }
  return json(viewRing(await advance(db, ring), account.id));
}
async function lockPractice(db, ring, leg) {
  check(await moveLeg(db, leg, "wait", "locked"), "Your coins are already locked.", 409);
  try {
    const paid = await run(
      db,
      `UPDATE hw_balances SET amt=amt-? WHERE acct=? AND chain=?`,
      leg.amt,
      leg.acct,
      leg.chain
    );
    if (!paid) throw new Error("No balance.");
  } catch {
    await moveLeg(db, leg, "locked", "wait");
    const { coin, name } = CHAINS[leg.chain];
    throw new HttpError(`You do not have enough ${coin} on ${name}.`);
  }
  const next = ring.legs[leg.i + 1];
  if (next?.bot) await scheduleLeg(db, next, Date.now() + 1200);
  const waitsForPerson = ring.legs.some((x) => x.i > leg.i && !x.bot);
  if (ring.noshow || waitsForPerson) {
    ring.expire = now() + (ring.noshow ? NO_SHOW_WINDOW : PERSON_WINDOW);
    await run(db, `UPDATE hw_rings SET expire=? WHERE id=?`, ring.expire, ring.id);
  }
}
async function postCancel(context) {
  const { db, account } = context;
  const { ring, leg } = await ownRing(context);
  check(
    leg.i === 0 && ring.state === "locking" && ring.legs.every((x) => x.state === "wait"),
    "This swap already started, so it can no longer be cancelled.",
    409
  );
  if (await moveRing(db, ring, "locking", "cancelled", { done: now() })) {
    for (const x of ring.legs) {
      if (!x.offer) continue;
      await run(db, `UPDATE hw_offers SET left=left+? WHERE id=? AND state='open'`, x.amt, x.offer);
    }
  }
  bookChanged();
  return json(viewRing(ring, account.id));
}
async function postCollect(context) {
  const { db, account, input } = context;
  const { ring, leg } = await ownRing(context);
  check(ring.net === "practice", "On testnet, collect with your wallet.", 409);
  check(ring.state === "ready" && leg.i === 0, "This swap is not ready to collect.", 409);
  check(
    HASH.test(input.secret || "") && await sha256Hex(fromHex(input.secret)) === ring.hash,
    "The secret does not match the hash of this swap."
  );
  check(await moveRing(db, ring, "ready", "claiming", { secret: input.secret }), "Already collected.", 409);
  await payLeg(db, ring.legs.at(-1));
  for (let i = ring.n - 2; i >= 0; i--) {
    await scheduleLeg(db, ring.legs[i], Date.now() + (ring.n - 1 - i) * 900);
  }
  return json(viewRing(ring, account.id));
}
async function postSync(context) {
  const { db, env, account } = context;
  const { ring } = await ownRing(context);
  if (ring.net === "testnet") {
    const contracts = await contractsByChain(db);
    const locked = ring.legs.filter((leg) => leg.state === "locked");
    await Promise.all(locked.map((leg) => syncLeg(db, env, contracts[leg.chain], ring, leg)));
  }
  return json(viewRing(await advance(db, ring), account.id));
}
async function syncLeg(db, env, contract, ring, leg) {
  const state = await lockState(env, contract, leg);
  if (state === LOCK_STATE.refunded) await moveLeg(db, leg, "locked", "refunded");
  if (state !== LOCK_STATE.claimed) return;
  const claim = await readClaim(env, contract, leg);
  if (!claim) return;
  await moveLeg(db, leg, "locked", "claimed", { end_tx: claim.tx });
  if (!ring.secret) await moveRing(db, ring, ring.state, "claiming", { secret: claim.secret });
}

// node_modules/@noble/hashes/_u64.js
var fromNumH = (n) => n / 2 ** 32 | 0;
var fromNumL = (n) => n >>> 0;
function setU64FromNum(view, byteOffset, n, isLE2) {
  const h = fromNumH(n);
  const l = fromNumL(n);
  view.setUint32(byteOffset, isLE2 ? l : h, isLE2);
  view.setUint32(byteOffset + 4, isLE2 ? h : l, isLE2);
}

// node_modules/@noble/hashes/utils.js
function isBytes(a) {
  return a instanceof Uint8Array || ArrayBuffer.isView(a) && a.constructor.name === "Uint8Array" && "BYTES_PER_ELEMENT" in a && a.BYTES_PER_ELEMENT === 1;
}
var atitle = (title) => title ? `"${title}" ` : "";
function anumber(n, title = "") {
  if (typeof n !== "number")
    throw new TypeError(atitle(title) + "expected number, got " + typeof n);
  if (!Number.isSafeInteger(n) || n < 0)
    throw new RangeError(atitle(title) + "expected integer >= 0, got " + n);
  return n;
}
function _checkOutputLength(length, title = "outputLen") {
  anumber(length, title);
  if (length >= 2 ** 29)
    throw new RangeError(atitle(title) + "expected fewer than 2^29 bytes");
  return length;
}
function abool(value, title = "") {
  if (typeof value !== "boolean")
    throw new TypeError(atitle(title) + "expected boolean, got type=" + typeof value);
  return value;
}
function abytes(value, length, title = "") {
  if (isBytes(value) && (length === void 0 || value.length === length))
    return value;
  if (length !== void 0)
    anumber(length, "length");
  const bytes = isBytes(value);
  const ofLen = length !== void 0 ? ` of length ${length}` : "";
  const got = bytes ? `length=${value.length}` : `type=${typeof value}`;
  const message = atitle(title) + "expected Uint8Array" + ofLen + ", got " + got;
  if (!bytes)
    throw new TypeError(message);
  throw new RangeError(message);
}
function ahash(h) {
  if (typeof h !== "function" || typeof h.create !== "function")
    throw new TypeError("expected hash wrapped by utils.createHasher");
  if (Object.prototype.hasOwnProperty.call(h, "tupleMode") && h.tupleMode)
    throw new TypeError("expected a byte-stream hash");
  anumber(h.outputLen);
  anumber(h.blockLen);
  if (h.outputLen < 1 || h.blockLen < 1)
    throw new Error("hash blockLen / outputLen must be >= 1");
}
function aexists(instance, checkFinished = true) {
  if (checkFinished !== true && checkFinished !== false)
    throw new TypeError('"checkFinished" expected boolean, got type=' + typeof checkFinished);
  if (instance.destroyed)
    throw new Error("hash was destroyed");
  if (checkFinished && instance.finished)
    throw new Error("digest() was already called");
}
function aoutput(out, instance) {
  abytes(out, void 0, "output");
  const min = instance.outputLen;
  if (!(out.length >= min)) {
    throw new RangeError('"output" expected length >= ' + min);
  }
}
function _i32(arr) {
  return new Int32Array(arr.buffer, arr.byteOffset, Math.floor(arr.byteLength / 4));
}
function clean(...arrays) {
  for (let i = 0; i < arrays.length; i++) {
    arrays[i].fill(0);
  }
}
function createView(arr) {
  return new DataView(arr.buffer, arr.byteOffset, arr.byteLength);
}
var isLE = /* @__PURE__ */ (() => new Uint8Array(new Uint32Array([287454020]).buffer)[0] === 68)();
function byteSwap(word2) {
  return word2 << 24 & 4278190080 | word2 << 8 & 16711680 | word2 >>> 8 & 65280 | word2 >>> 24 & 255;
}
function byteSwap32(arr) {
  for (let i = 0; i < arr.length; i++) {
    arr[i] = byteSwap(arr[i]);
  }
  return arr;
}
var swap32IfBE = isLE ? (u) => u : byteSwap32;
var hasHexBuiltin = /* @__PURE__ */ (() => (
  // @ts-ignore
  typeof Uint8Array.from([]).toHex === "function" && typeof Uint8Array.fromHex === "function"
))();
var hexes = /* @__PURE__ */ Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, "0"));
function bytesToHex(bytes) {
  abytes(bytes);
  if (hasHexBuiltin)
    return bytes.toHex();
  const batch = [];
  let hex = "";
  for (const byte of bytes) {
    batch.push(hexes[byte]);
    if (batch.length === 4096) {
      hex += batch.join("");
      batch.length = 0;
    }
  }
  return hex + batch.join("");
}
function asciiToBase16(ch) {
  return ch >= 48 && ch <= 57 ? ch - 48 : ch >= 65 && ch <= 70 ? ch - (65 - 10) : ch >= 97 && ch <= 102 ? ch - (97 - 10) : void 0;
}
function hexToBytes(hex) {
  if (typeof hex !== "string")
    throw new TypeError("hex string expected, got " + typeof hex);
  if (hasHexBuiltin) {
    try {
      return Uint8Array.fromHex(hex);
    } catch (error) {
      if (error instanceof SyntaxError)
        throw new RangeError(error.message);
      throw error;
    }
  }
  const hl = hex.length;
  const al = hl / 2;
  if (hl % 2)
    throw new RangeError("hex string expected, got unpadded hex of length " + hl);
  const array = new Uint8Array(al);
  for (let ai = 0, hi = 0; ai < al; ai++, hi += 2) {
    const n1 = asciiToBase16(hex.charCodeAt(hi));
    const n2 = asciiToBase16(hex.charCodeAt(hi + 1));
    if (n1 === void 0 || n2 === void 0) {
      const char = hex[hi] + hex[hi + 1];
      throw new RangeError('hex string expected, got non-hex character "' + char + '" at index ' + hi);
    }
    array[ai] = n1 * 16 + n2;
  }
  return array;
}
function concatBytes(...arrays) {
  let sum = 0;
  for (let i = 0; i < arrays.length; i++) {
    const a = arrays[i];
    abytes(a);
    sum += a.length;
  }
  const res = new Uint8Array(sum);
  for (let i = 0, pad = 0; i < arrays.length; i++) {
    const a = arrays[i];
    res.set(a, pad);
    pad += a.length;
  }
  return res;
}
function _hashOnce(hash, message) {
  try {
    _checkOutputLength(hash.outputLen);
    return hash.update(message).digest();
  } catch (error) {
    hash.destroy();
    throw error;
  }
}
function _digestOutput(hash) {
  let out;
  try {
    out = new Uint8Array(_checkOutputLength(hash.outputLen));
    hash.digestInto(out);
    return out;
  } catch (error) {
    if (out)
      clean(out);
    hash.destroy();
    throw error;
  }
}
function _wrapShortHash(stateful, maxLen, direct, onlyDefaultOpts = false) {
  const U8_PROTOTYPE = Uint8Array.prototype;
  const GET_PROTOTYPE = Object.getPrototypeOf;
  const IS_VIEW = ArrayBuffer.isView;
  const HAS_OWN = Object.prototype.hasOwnProperty;
  const GET_TAG = Object.getOwnPropertyDescriptor(GET_PROTOTYPE(U8_PROTOTYPE), Symbol.toStringTag).get;
  const oneShot = (msg, opts) => (
    // These intrinsic checks cannot invoke input-controlled code: Proxies fail isView before
    // getPrototypeOf, while subclasses, Buffer, cross-realm views, and forged metadata stay on the
    // stateful path. Passing all checks guarantees a plain Uint8Array, so abytes(msg) is skipped.
    onlyDefaultOpts && opts !== void 0 || !IS_VIEW(msg) || GET_PROTOTYPE(msg) !== U8_PROTOTYPE || GET_TAG.call(msg) !== "Uint8Array" || HAS_OWN.call(msg, "length") || HAS_OWN.call(msg, "buffer") || HAS_OWN.call(msg, "byteOffset") || HAS_OWN.call(msg, "byteLength") || msg.length > maxLen ? stateful(msg, opts) : direct(msg, msg.length)
  );
  return Object.freeze(Object.assign(oneShot, stateful));
}
function _initHasher(hashC, hashCons, info) {
  const tmp = hashCons(void 0);
  hashC.outputLen = tmp.outputLen;
  hashC.blockLen = tmp.blockLen;
  hashC.canXOF = tmp.canXOF;
  hashC.create = (opts) => hashCons(opts);
  if (info)
    Object.assign(hashC, info);
  return Object.freeze(hashC);
}
function _createHasher(hashCons, info) {
  const hashC = (msg, opts) => {
    const h = hashCons(opts);
    try {
      return h.update(msg).digest();
    } catch (error) {
      h.destroy();
      throw error;
    }
  };
  return _initHasher(hashC, hashCons, info);
}
function randomBytes(bytesLength = 32) {
  anumber(bytesLength, "bytesLength");
  const cr = typeof globalThis === "object" ? globalThis.crypto : null;
  if (typeof cr?.getRandomValues !== "function")
    throw new Error("crypto.getRandomValues must be defined");
  if (bytesLength > 65536)
    throw new RangeError(`"bytesLength" expected <= 65536, got ${bytesLength}`);
  return cr.getRandomValues(new Uint8Array(bytesLength));
}
var oidNist = (suffix) => ({
  // Current NIST hashAlgs suffixes used here fit in one DER subidentifier octet.
  // Larger suffix values would need base-128 OID encoding and a different length byte.
  oid: Uint8Array.from([6, 9, 96, 134, 72, 1, 101, 3, 4, 2, suffix])
});

// node_modules/@noble/hashes/_md.js
var HashMD = class {
  blockLen;
  outputLen;
  canXOF = false;
  padOffset;
  isLE;
  // For partial updates less than block size
  buffer;
  view;
  finished = false;
  length = 0;
  pos = 0;
  destroyed = false;
  constructor(blockLen, outputLen, padOffset, isLE2) {
    anumber(blockLen, "blockLen");
    anumber(outputLen, "outputLen");
    anumber(padOffset, "padOffset");
    abool(isLE2, "isLE");
    this.blockLen = blockLen;
    this.outputLen = outputLen;
    this.padOffset = padOffset;
    this.isLE = isLE2;
    this.buffer = new Uint8Array(blockLen);
    this.view = createView(this.buffer);
  }
  update(data) {
    aexists(this);
    abytes(data);
    const { view, buffer, blockLen } = this;
    const len = data.length;
    let processed = false;
    for (let pos = 0; pos < len; ) {
      const take = Math.min(blockLen - this.pos, len - pos);
      if (take === blockLen) {
        if (len - pos < 2 * blockLen && data.byteLength - pos >= blockLen) {
          buffer.set(len === blockLen ? data : data.subarray(pos, pos + blockLen));
          this.process(view, 0);
          buffer.fill(0);
          pos += blockLen;
          processed = true;
          continue;
        }
        const dataView = createView(data);
        for (; blockLen <= len - pos; pos += blockLen)
          this.process(dataView, pos);
        processed = true;
        continue;
      }
      buffer.set(pos === 0 && take === len ? data : data.subarray(pos, pos + take), this.pos);
      this.pos += take;
      pos += take;
      if (this.pos === blockLen) {
        this.process(view, 0);
        this.pos = 0;
        processed = true;
      }
    }
    this.length += data.length;
    if (processed)
      this.roundClean();
    return this;
  }
  digestInto(out) {
    aexists(this);
    aoutput(out, this);
    this.finished = true;
    const { buffer, view, blockLen, isLE: isLE2 } = this;
    let { pos } = this;
    buffer[pos++] = 128;
    buffer.fill(0, pos);
    if (this.padOffset > blockLen - pos) {
      this.process(view, 0);
      buffer.fill(0);
    }
    setU64FromNum(view, blockLen - 8, this.length * 8, isLE2);
    this.process(view, 0);
    this.roundClean();
    const len = this.outputLen;
    const outLen = len / 4;
    const state = this.get();
    if (len % 4 || outLen > state.length)
      throw new Error("invalid outputLen");
    for (let i = 0, p = 0; i < outLen; i++, p += 4) {
      const w = state[i];
      if (isLE2) {
        out[p] = w;
        out[p + 1] = w >>> 8;
        out[p + 2] = w >>> 16;
        out[p + 3] = w >>> 24;
      } else {
        out[p] = w >>> 24;
        out[p + 1] = w >>> 16;
        out[p + 2] = w >>> 8;
        out[p + 3] = w;
      }
    }
  }
  digest() {
    const { buffer, outputLen } = this;
    this.digestInto(buffer);
    const res = buffer.slice(0, outputLen);
    this.destroy();
    return res;
  }
  _cloneIntoMeta(to) {
    const { buffer, length, finished, destroyed, pos } = this;
    to.destroyed = destroyed;
    to.finished = finished;
    to.length = length;
    to.pos = pos;
    if (pos)
      to.buffer.set(buffer);
    return to;
  }
  clone() {
    return this._cloneInto();
  }
};
function _primeRoots(out, fn, check2) {
  let h = 0;
  for (let p = 2, i = 0; i < out.length; p++) {
    let d = 2;
    while (p % d)
      d++;
    if (d === p) {
      const w = fn(p) % 1 * 2 ** 32 | 0;
      out[i++] = w;
      h = (h << 5) - h + w | 0;
    }
  }
  if (h !== check2)
    throw new Error("invalid SHA2 constants");
  return out;
}
var SHA256_IV = /* @__PURE__ */ _primeRoots(
  /* @__PURE__ */ new Uint32Array(8),
  Math.sqrt,
  -1516613119
);

// node_modules/@noble/hashes/sha2.js
var SHA256_K = /* @__PURE__ */ _primeRoots(
  /* @__PURE__ */ new Int32Array(64),
  Math.cbrt,
  -366505483
);
var SHA256_W = /* @__PURE__ */ new Int32Array(/* @__PURE__ */ new ArrayBuffer(64));
var sha256OneShotBusy = false;
function setBig32(out, pos, word2) {
  out[pos] = word2 >>> 24;
  out[pos + 1] = word2 >>> 16;
  out[pos + 2] = word2 >>> 8;
  out[pos + 3] = word2;
}
var SHA256_S = /* @__PURE__ */ new Int32Array(8);
function sha256Compress(S, W) {
  let A = S[0], B = S[1], C = S[2], D = S[3], E = S[4], F = S[5], G = S[6], H = S[7];
  let T1 = 0, T2 = 0;
  for (let i = 0; i < 64; i += 2) {
    const j = i & 15;
    let w0 = W[j];
    if (i >= 16) {
      const W15 = W[j + 1 & 15], W2 = W[j + 14 & 15];
      w0 = (w0 + ((W15 >>> 7 | W15 << 25) ^ (W15 >>> 18 | W15 << 14) ^ W15 >>> 3) | 0) + (W[j + 9 & 15] + ((W2 >>> 17 | W2 << 15) ^ (W2 >>> 19 | W2 << 13) ^ W2 >>> 10) | 0) | 0;
      W[j] = w0;
    }
    T1 = ((H + SHA256_K[i] | 0) + w0 | 0) + (G ^ E & (F ^ G)) | 0;
    T1 = T1 + ((E >>> 6 | E << 26) ^ (E >>> 11 | E << 21) ^ (E >>> 25 | E << 7)) | 0;
    T2 = ((A >>> 2 | A << 30) ^ (A >>> 13 | A << 19) ^ (A >>> 22 | A << 10)) + (A & B ^ C & (A ^ B)) | 0;
    H = G;
    G = F;
    F = E;
    E = D + T1 | 0;
    D = C;
    C = B;
    B = A;
    A = T1 + T2 | 0;
    const j1 = i + 1 & 15;
    let w1 = W[j1];
    if (i >= 16) {
      const W15 = W[j1 + 1 & 15], W2 = W[j1 + 14 & 15];
      w1 = (w1 + ((W15 >>> 7 | W15 << 25) ^ (W15 >>> 18 | W15 << 14) ^ W15 >>> 3) | 0) + (W[j1 + 9 & 15] + ((W2 >>> 17 | W2 << 15) ^ (W2 >>> 19 | W2 << 13) ^ W2 >>> 10) | 0) | 0;
      W[j1] = w1;
    }
    T1 = ((H + SHA256_K[i + 1] | 0) + w1 | 0) + (G ^ E & (F ^ G)) | 0;
    T1 = T1 + ((E >>> 6 | E << 26) ^ (E >>> 11 | E << 21) ^ (E >>> 25 | E << 7)) | 0;
    T2 = ((A >>> 2 | A << 30) ^ (A >>> 13 | A << 19) ^ (A >>> 22 | A << 10)) + (A & B ^ C & (A ^ B)) | 0;
    H = G;
    G = F;
    F = E;
    E = D + T1 | 0;
    D = C;
    C = B;
    B = A;
    A = T1 + T2 | 0;
  }
  S[0] = A + S[0] | 0;
  S[1] = B + S[1] | 0;
  S[2] = C + S[2] | 0;
  S[3] = D + S[3] | 0;
  S[4] = E + S[4] | 0;
  S[5] = F + S[5] | 0;
  S[6] = G + S[6] | 0;
  S[7] = H + S[7] | 0;
}
function sha256OneShotCore(input, len, IV, outputLen, W, S) {
  S.set(IV);
  for (let start = 0; ; start += 64) {
    const blockLen = Math.min(64, Math.max(0, len - start));
    let pos = 0;
    for (; pos + 4 <= blockLen; pos += 4) {
      const offset = start + pos;
      W[pos >>> 2] = input[offset] << 24 | input[offset + 1] << 16 | input[offset + 2] << 8 | input[offset + 3];
    }
    for (let i = pos >>> 2; i < 16; i++)
      W[i] = 0;
    let word2 = 0;
    let shift = 24;
    for (; pos < blockLen; pos++, shift -= 8)
      word2 |= input[start + pos] << shift;
    if (len >= start && blockLen < 64)
      W[pos >>> 2] = word2 | 128 << shift;
    const last = len - start < 56;
    if (last)
      W[15] = len * 8;
    sha256Compress(S, W);
    if (last)
      break;
  }
  const out = new Uint8Array(outputLen);
  for (let pos = 0; pos < outputLen; pos += 4)
    setBig32(out, pos, S[pos >>> 2]);
  return out;
}
function sha256HashOneShot(input, len, IV, outputLen) {
  const shared = !sha256OneShotBusy;
  const W = shared ? SHA256_W : new Int32Array(16);
  const S = shared ? SHA256_S : new Int32Array(8);
  if (shared)
    sha256OneShotBusy = true;
  try {
    return sha256OneShotCore(input, len, IV, outputLen, W, S);
  } finally {
    for (let i = 0; i < 16; i++)
      W[i] = 0;
    for (let i = 0; i < 8; i++)
      S[i] = 0;
    if (shared)
      sha256OneShotBusy = false;
  }
}
function sha256Wrap(stateful, IV) {
  const outputLen = stateful.outputLen;
  return _wrapShortHash(stateful, 119, (input, len) => sha256HashOneShot(input, len, IV, outputLen));
}
var SHA2_32B = class extends HashMD {
  // Chaining value in one Int32Array(8), updated in place by the shared sha256Compress().
  S;
  constructor(outputLen, IV) {
    super(64, outputLen, 8, false);
    const S = new Int32Array(8);
    S.set(IV);
    this.S = S;
  }
  get() {
    return this.S;
  }
  _cloneInto(to) {
    (to ||= new this.constructor()).S.set(this.S);
    return this._cloneIntoMeta(to);
  }
  process(view, offset) {
    for (let i = 0; i < 16; i++, offset += 4)
      SHA256_W[i] = view.getInt32(offset, false);
    sha256Compress(this.S, SHA256_W);
  }
  roundClean() {
    for (let i = 0; i < 16; i++)
      SHA256_W[i] = 0;
  }
  destroy() {
    this.destroyed = true;
    this.buffer.fill(0);
    for (let i = 0; i < 8; i++)
      this.S[i] = 0;
  }
};
var _SHA256 = class extends SHA2_32B {
  constructor() {
    super(32, SHA256_IV);
  }
};
var sha256 = /* @__PURE__ */ sha256Wrap(
  /* @__PURE__ */ _createHasher(() => new _SHA256(), /* @__PURE__ */ oidNist(1)),
  SHA256_IV
);

// node_modules/@noble/curves/utils.js
/*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
function aarray(item, title, inner = () => {
}) {
  if (!Array.isArray(item))
    throw new TypeError(`"${title}" expected array, got type=${typeof item}`);
  for (let i = 0; i < item.length; i++)
    inner(item[i], `${title}[${i}]`);
  return item;
}
var abytes2 = (value, length, title) => abytes(value, length, title);
var anumber2 = anumber;
function astring(value, title = "") {
  if (typeof value !== "string") {
    const prefix = title && `"${title}" `;
    throw new TypeError(prefix + "expected string, got type=" + typeof value);
  }
  return value;
}
function aobject(value, title = "object") {
  if (value === null || typeof value !== "object" || Array.isArray(value) || ArrayBuffer.isView(value) || Object.prototype.toString.call(value) !== "[object Object]")
    throw new TypeError(title === "object" ? "expected valid options object" : `"${title}" expected object, got type=${typeof value}`);
  return value;
}
var hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
function _getOwnOption(options, key) {
  const o = options;
  if (hasOwn(o, key))
    return options[key];
  if (!(key in o))
    return void 0;
  for (let p = Object.getPrototypeOf(o); p !== null; p = Object.getPrototypeOf(p)) {
    if (!hasOwn(p, key))
      continue;
    if (p === Object.prototype)
      return void 0;
    throw new TypeError(`param "${String(key)}" is invalid: expected own property`);
  }
  return void 0;
}
function afunction(value, title) {
  if (typeof value !== "function")
    throw new TypeError(`"${title}" is invalid: expected function, got ${typeof value}`);
  return value;
}
var bytesToHex2 = bytesToHex;
var concatBytes2 = (...arrays) => concatBytes(...arrays);
var hexToBytes2 = (hex) => hexToBytes(hex);
var isBytes2 = isBytes;
var randomBytes2 = (bytesLength) => randomBytes(bytesLength);
var _0n = /* @__PURE__ */ BigInt(0);
var _1n = /* @__PURE__ */ BigInt(1);
var atitle2 = (title) => title ? `"${title}" ` : "";
function abool2(value, title = "") {
  if (typeof value !== "boolean")
    throw new TypeError(atitle2(title) + "expected boolean, got type=" + typeof value);
  return value;
}
function abignumber(n) {
  if (typeof n === "bigint") {
    if (!isPosBig(n))
      throw new RangeError("positive bigint expected, got " + n);
  } else
    anumber2(n);
  return n;
}
function asafenumber(value, title = "") {
  if (typeof value !== "number") {
    const prefix = title && `"${title}" `;
    throw new TypeError(prefix + "expected number, got type=" + typeof value);
  }
  if (!Number.isSafeInteger(value)) {
    const prefix = title && `"${title}" `;
    throw new RangeError(prefix + "expected safe integer, got " + value);
  }
}
function numberToHexUnpadded(num) {
  const hex = abignumber(num).toString(16);
  return hex.length & 1 ? "0" + hex : hex;
}
function hexToNumber(hex) {
  if (typeof hex !== "string")
    throw new TypeError("hex string expected, got " + typeof hex);
  return hex === "" ? _0n : BigInt("0x" + hex);
}
function bytesToNumberBE(bytes) {
  return hexToNumber(bytesToHex(bytes));
}
function bytesToNumberLE(bytes) {
  return hexToNumber(bytesToHex(copyBytes(abytes(bytes)).reverse()));
}
function numberToBytesBE(n, len) {
  anumber(len);
  if (len === 0)
    throw new Error("zero output length is invalid");
  n = abignumber(n);
  const expectedLen = len * 2;
  const hex = n.toString(16);
  if (hex.length > expectedLen)
    throw new RangeError("number is too large");
  return hexToBytes(hex.padStart(expectedLen, "0"));
}
function numberToBytesLE(n, len) {
  return numberToBytesBE(n, len).reverse();
}
function copyBytes(bytes) {
  return Uint8Array.from(abytes2(bytes));
}
function isPosBig(n) {
  return typeof n === "bigint" && _0n <= n;
}
function inRange(n, min, max) {
  return isPosBig(n) && isPosBig(min) && isPosBig(max) && min <= n && n < max;
}
function aInRange(title, n, min, max) {
  if (!inRange(n, min, max))
    throw new RangeError("expected valid " + title + ": " + min + " <= n < " + max + ", got " + n);
}
function bitLen(n) {
  if (n < _0n)
    throw new Error("expected non-negative bigint, got " + n);
  return n === _0n ? 0 : n.toString(2).length;
}
var bitMask = (n) => {
  anumber2(n, "n");
  return (_1n << BigInt(n)) - _1n;
};
function createHmacDrbg(hashLen, qByteLen, hmacFn) {
  anumber(hashLen, "hashLen");
  anumber(qByteLen, "qByteLen");
  if (typeof hmacFn !== "function")
    throw new TypeError("hmacFn must be a function");
  const u8n = (len) => new Uint8Array(len);
  const NULL = Uint8Array.of();
  const byte0 = Uint8Array.of(0);
  const byte1 = Uint8Array.of(1);
  const _maxDrbgIters = 1e3;
  let v = u8n(hashLen);
  let k = u8n(hashLen);
  let i = 0;
  const reset = () => {
    v.fill(1);
    k.fill(0);
    i = 0;
  };
  const h = (...msgs) => hmacFn(k, concatBytes2(v, ...msgs));
  const reseed = (seed = NULL) => {
    k = h(byte0, seed);
    v = h();
    if (seed.length === 0)
      return;
    k = h(byte1, seed);
    v = h();
  };
  const gen = () => {
    if (i++ >= _maxDrbgIters)
      throw new Error("drbg: tried max amount of iterations");
    let len = 0;
    const out = [];
    while (len < qByteLen) {
      v = h();
      const sl = v.slice();
      out.push(sl);
      len += v.length;
    }
    return concatBytes2(...out);
  };
  const genUntil = (seed, pred) => {
    reset();
    reseed(seed);
    let res = void 0;
    while ((res = pred(gen())) === void 0)
      reseed();
    reset();
    return res;
  };
  return genUntil;
}
function validateObject(object, fields = {}, optFields = {}, title = "object") {
  aobject(object, title);
  aobject(fields, "fields");
  aobject(optFields, "optFields");
  function checkField(fieldName, expectedType, isOpt) {
    const label = title === "object" ? `param "${String(fieldName)}"` : `"${title}.${String(fieldName)}"`;
    let val;
    if (!isOpt && expectedType === "function") {
      val = object[fieldName];
    } else {
      try {
        val = _getOwnOption(object, fieldName);
      } catch {
        throw new TypeError(`${label} is invalid: expected own property`);
      }
    }
    if (isOpt && val === void 0)
      return;
    const current = typeof val;
    if (current !== expectedType || val === null)
      throw new TypeError(`${label} is invalid: expected ${expectedType}, got ${current}`);
  }
  const iter = (f, isOpt) => Object.entries(f).forEach(([k, v]) => checkField(k, v, isOpt));
  iter(fields, false);
  iter(optFields, true);
}

// node_modules/@noble/curves/abstract/modular.js
/*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
var _0n2 = /* @__PURE__ */ BigInt(0);
var _1n2 = /* @__PURE__ */ BigInt(1);
var _2n = /* @__PURE__ */ BigInt(2);
var _3n = /* @__PURE__ */ BigInt(3);
var _4n = /* @__PURE__ */ BigInt(4);
var _5n = /* @__PURE__ */ BigInt(5);
var _7n = /* @__PURE__ */ BigInt(7);
var _8n = /* @__PURE__ */ BigInt(8);
var _9n = /* @__PURE__ */ BigInt(9);
var _15n = /* @__PURE__ */ BigInt(15);
var _16n = /* @__PURE__ */ BigInt(16);
var POW_WINDOWED_MIN = /* @__PURE__ */ BigInt("0x10000000000000000");
function mod(a, b) {
  if (b <= _0n2)
    throw new Error("mod: expected positive modulus, got " + b);
  const result = a % b;
  return result >= _0n2 ? result : b + result;
}
function pow(num, power, modulo) {
  if (modulo <= _1n2)
    throw new Error("pow: expected modulus > 1, got " + modulo);
  if (typeof power !== "bigint")
    throw new TypeError("invalid exponent: expected bigint, got " + typeof power);
  if (power < _0n2)
    throw new Error("invalid exponent, negatives unsupported");
  if (power === _0n2)
    return _1n2;
  if (power === _1n2)
    return num;
  let d = num % modulo;
  if (d < _0n2)
    d += modulo;
  if (power < POW_WINDOWED_MIN) {
    let p2 = _1n2;
    while (power > _0n2) {
      if (power & _1n2)
        p2 = p2 * d % modulo;
      d = d * d % modulo;
      power >>= _1n2;
    }
    return p2;
  }
  const digits = [];
  while (power > _0n2) {
    digits.push(Number(power & _15n));
    power >>= _4n;
  }
  const table = new Array(16);
  table[0] = _1n2;
  table[1] = d;
  for (let i = 2; i < 16; i++)
    table[i] = table[i - 1] * d % modulo;
  let p = table[digits[digits.length - 1]];
  for (let w = digits.length - 2; w >= 0; w--) {
    p = p * p % modulo;
    p = p * p % modulo;
    p = p * p % modulo;
    p = p * p % modulo;
    const digit = digits[w];
    if (digit !== 0)
      p = p * table[digit] % modulo;
  }
  return p;
}
function pow2(x, power, modulo) {
  if (modulo <= _1n2)
    throw new Error("pow2: expected modulus > 1, got " + modulo);
  if (power < _0n2)
    throw new Error("pow2: expected non-negative exponent, got " + power);
  let res = x;
  while (power-- > _0n2) {
    res *= res;
    res %= modulo;
  }
  return res;
}
function invert(number, modulo) {
  if (number === _0n2)
    throw new Error("invert: expected non-zero number");
  if (modulo <= _1n2)
    throw new Error("invert: expected modulus > 1, got " + modulo);
  let a = mod(number, modulo);
  let b = modulo;
  let x = _0n2, u = _1n2;
  while (a !== _0n2) {
    const q = b / a;
    const r = b - a * q;
    const m = x - u * q;
    b = a, a = r, x = u, u = m;
  }
  const gcd = b;
  if (gcd !== _1n2)
    throw new Error("invert: does not exist");
  return mod(x, modulo);
}
function invertCt(a, prime) {
  if (prime <= _1n2)
    throw new Error("invertCt: expected prime modulus > 1, got " + prime);
  const an = mod(a, prime);
  if (an === _0n2)
    throw new Error("invertCt: expected non-zero number");
  const inverse = pow(an, prime - _2n, prime);
  if (mod(an * inverse, prime) !== _1n2)
    throw new Error("invertCt: does not exist");
  return inverse;
}
function assertIsSquare(Fp, root, n) {
  const F = Fp;
  if (!F.eql(F.sqr(root), n))
    throw new Error("Cannot find square root");
}
function aoddModulus(order, fnName) {
  if ((order & _1n2) === _0n2)
    throw new Error(fnName + ": expected odd modulus, got " + order);
}
function sqrt3mod4(Fp, n) {
  const F = Fp;
  const p1div4 = (F.ORDER + _1n2) / _4n;
  const root = F.pow(n, p1div4);
  assertIsSquare(F, root, n);
  return root;
}
function sqrt5mod8(Fp, n) {
  const F = Fp;
  const p5div8 = (F.ORDER - _5n) / _8n;
  const n2 = F.mul(n, _2n);
  const v = F.pow(n2, p5div8);
  const nv = F.mul(n, v);
  const i = F.mul(F.mul(nv, _2n), v);
  const root = F.mul(nv, F.sub(i, F.ONE));
  assertIsSquare(F, root, n);
  return root;
}
function sqrt9mod16(P) {
  const Fp_ = Field(P);
  const tn = tonelliShanks(P);
  const c1 = tn(Fp_, Fp_.neg(Fp_.ONE));
  const c2 = tn(Fp_, c1);
  const c3 = tn(Fp_, Fp_.neg(c1));
  const c4 = (P + _7n) / _16n;
  return ((Fp, n) => {
    const F = Fp;
    let tv1 = F.pow(n, c4);
    let tv2 = F.mul(tv1, c1);
    const tv3 = F.mul(tv1, c2);
    const tv4 = F.mul(tv1, c3);
    const e1 = F.eql(F.sqr(tv2), n);
    const e2 = F.eql(F.sqr(tv3), n);
    tv1 = F.cmov(tv1, tv2, e1);
    tv2 = F.cmov(tv4, tv3, e2);
    const e3 = F.eql(F.sqr(tv2), n);
    const root = F.cmov(tv1, tv2, e3);
    assertIsSquare(F, root, n);
    return root;
  });
}
function tonelliShanks(P) {
  if (P < _3n)
    throw new Error("sqrt is not defined for small field");
  aoddModulus(P, "tonelliShanks");
  let Q = P - _1n2;
  let S = 0;
  while (Q % _2n === _0n2) {
    Q /= _2n;
    S++;
  }
  let Z = _2n;
  const _Fp = Field(P);
  while (FpLegendre(_Fp, Z) === 1) {
    if (Z++ > 1e3)
      throw new Error("Cannot find square root: probably non-prime P");
  }
  if (S === 1)
    return sqrt3mod4;
  let cc = _Fp.pow(Z, Q);
  const Q1div2 = (Q + _1n2) / _2n;
  return function tonelliSlow(Fp, n) {
    const F = Fp;
    if (F.is0(n))
      return n;
    if (FpLegendre(F, n) !== 1)
      throw new Error("Cannot find square root");
    let M = S;
    let c = F.mul(F.ONE, cc);
    let t = F.pow(n, Q);
    let R = F.pow(n, Q1div2);
    while (!F.eql(t, F.ONE)) {
      if (F.is0(t))
        throw new Error("Cannot find square root: probably non-prime P");
      let i = 1;
      let t_tmp = F.sqr(t);
      while (!F.eql(t_tmp, F.ONE)) {
        i++;
        t_tmp = F.sqr(t_tmp);
        if (i === M)
          throw new Error("Cannot find square root");
      }
      const exponent = _1n2 << BigInt(M - i - 1);
      const b = F.pow(c, exponent);
      M = i;
      c = F.sqr(b);
      t = F.mul(t, c);
      R = F.mul(R, b);
    }
    return R;
  };
}
function FpSqrt(P) {
  aoddModulus(P, "Fp.sqrt");
  if (P % _4n === _3n)
    return sqrt3mod4;
  if (P % _8n === _5n)
    return sqrt5mod8;
  if (P % _16n === _9n)
    return sqrt9mod16(P);
  return tonelliShanks(P);
}
var FIELD_FIELDS = [
  "create",
  "isValid",
  "is0",
  "neg",
  "inv",
  "sqrt",
  "sqr",
  "eql",
  "add",
  "sub",
  "mul",
  "pow",
  "div",
  "addN",
  "subN",
  "mulN",
  "sqrN"
];
function validateField(field) {
  aobject(field, "field");
  if (typeof field.ORDER !== "bigint")
    throw new TypeError('param "ORDER" is invalid: expected bigint, got ' + typeof field.ORDER);
  asafenumber(field.BYTES, "BYTES");
  asafenumber(field.BITS, "BITS");
  for (const name of FIELD_FIELDS)
    afunction(field[name], "field." + name);
  if (field.BYTES < 1 || field.BITS < 1)
    throw new Error("invalid field: expected BYTES/BITS > 0");
  if (field.ORDER <= _1n2)
    throw new Error("invalid field: expected ORDER > 1, got " + field.ORDER);
  return field;
}
function FpInvertBatch(Fp, nums, passZero = false) {
  validateField(Fp);
  aarray(nums, "nums");
  abool2(passZero, "passZero");
  const F = Fp;
  const inverted = new Array(nums.length).fill(passZero ? F.ZERO : void 0);
  const multipliedAcc = nums.reduce((acc, num, i) => {
    if (F.is0(num))
      return acc;
    inverted[i] = acc;
    return F.mul(acc, num);
  }, F.ONE);
  const invertedAcc = F.inv(multipliedAcc);
  nums.reduceRight((acc, num, i) => {
    if (F.is0(num))
      return acc;
    inverted[i] = F.mul(acc, inverted[i]);
    return F.mul(acc, num);
  }, invertedAcc);
  return inverted;
}
function FpLegendre(Fp, n) {
  validateField(Fp);
  const F = Fp;
  aoddModulus(F.ORDER, "FpLegendre");
  const p1mod2 = (F.ORDER - _1n2) / _2n;
  const powered = F.pow(n, p1mod2);
  const yes = F.eql(powered, F.ONE);
  const zero = F.eql(powered, F.ZERO);
  const no = F.eql(powered, F.neg(F.ONE));
  if (!yes && !zero && !no)
    throw new Error("invalid Legendre symbol result");
  return yes ? 1 : zero ? 0 : -1;
}
function nLength(n, nBitLength) {
  if (nBitLength !== void 0)
    anumber2(nBitLength);
  if (n <= _0n2)
    throw new Error("invalid n length: expected positive n, got " + n);
  if (nBitLength !== void 0 && nBitLength < 1)
    throw new Error("invalid n length: expected positive bit length, got " + nBitLength);
  const bits = bitLen(n);
  if (nBitLength !== void 0 && nBitLength < bits)
    throw new Error(`invalid n length: expected nBitLength (${nBitLength}) >= bitLen(n) (${bits})`);
  const _nBitLength = nBitLength !== void 0 ? nBitLength : bits;
  const nByteLength = Math.ceil(_nBitLength / 8);
  return { nBitLength: _nBitLength, nByteLength };
}
var FIELD_SQRT = /* @__PURE__ */ new WeakMap();
var _Field = class {
  ORDER;
  BITS;
  BYTES;
  isLE;
  ZERO = _0n2;
  ONE = _1n2;
  _lengths;
  _mod;
  constructor(ORDER, opts = {}) {
    if (ORDER <= _1n2)
      throw new Error("invalid field: expected ORDER > 1, got " + ORDER);
    let _nbitLength = void 0;
    this.isLE = false;
    validateObject(opts, {}, {
      BITS: "number",
      sqrt: "function",
      isLE: "boolean",
      allowedLengths: "object",
      modFromBytes: "boolean"
    });
    const BITS = _getOwnOption(opts, "BITS");
    const sqrt = _getOwnOption(opts, "sqrt");
    const isLE2 = _getOwnOption(opts, "isLE");
    const allowedLengths = _getOwnOption(opts, "allowedLengths");
    const modFromBytes = _getOwnOption(opts, "modFromBytes");
    if (typeof BITS === "number")
      _nbitLength = BITS;
    if (typeof sqrt === "function")
      Object.defineProperty(this, "sqrt", { value: sqrt, enumerable: true });
    if (typeof isLE2 === "boolean")
      this.isLE = isLE2;
    if (allowedLengths)
      this._lengths = Object.freeze(allowedLengths.slice());
    if (typeof modFromBytes === "boolean")
      this._mod = modFromBytes;
    const { nBitLength, nByteLength } = nLength(ORDER, _nbitLength);
    if (nByteLength > 2048)
      throw new Error("invalid field: expected ORDER of <= 2048 bytes");
    this.ORDER = ORDER;
    this.BITS = nBitLength;
    this.BYTES = nByteLength;
    Object.freeze(this);
  }
  create(num) {
    return mod(num, this.ORDER);
  }
  isValid(num) {
    if (typeof num !== "bigint")
      throw new TypeError("invalid field element: expected bigint, got " + typeof num);
    return _0n2 <= num && num < this.ORDER;
  }
  is0(num) {
    return num === _0n2;
  }
  // is valid and invertible
  isValidNot0(num) {
    return !this.is0(num) && this.isValid(num);
  }
  isOdd(num) {
    return (num & _1n2) === _1n2;
  }
  neg(num) {
    return mod(-num, this.ORDER);
  }
  eql(lhs, rhs) {
    return lhs === rhs;
  }
  sqr(num) {
    return mod(num * num, this.ORDER);
  }
  add(lhs, rhs) {
    return mod(lhs + rhs, this.ORDER);
  }
  sub(lhs, rhs) {
    return mod(lhs - rhs, this.ORDER);
  }
  mul(lhs, rhs) {
    return mod(lhs * rhs, this.ORDER);
  }
  pow(num, power) {
    return pow(num, power, this.ORDER);
  }
  div(lhs, rhs) {
    return mod(lhs * invert(rhs, this.ORDER), this.ORDER);
  }
  // Same as above, but doesn't normalize
  sqrN(num) {
    return num * num;
  }
  addN(lhs, rhs) {
    return lhs + rhs;
  }
  subN(lhs, rhs) {
    return lhs - rhs;
  }
  mulN(lhs, rhs) {
    return lhs * rhs;
  }
  inv(num) {
    return invert(num, this.ORDER);
  }
  sqrt(num) {
    let sqrt = FIELD_SQRT.get(this);
    if (!sqrt)
      FIELD_SQRT.set(this, sqrt = FpSqrt(this.ORDER));
    return sqrt(this, num);
  }
  toBytes(num) {
    return this.isLE ? numberToBytesLE(num, this.BYTES) : numberToBytesBE(num, this.BYTES);
  }
  fromBytes(bytes, skipValidation = false) {
    abytes2(bytes);
    abool2(skipValidation, "skipValidation");
    const { _lengths: allowedLengths, BYTES, isLE: isLE2, ORDER, _mod: modFromBytes } = this;
    if (allowedLengths) {
      if (bytes.length < 1 || !allowedLengths.includes(bytes.length) || bytes.length > BYTES) {
        throw new Error("Field.fromBytes: expected " + allowedLengths + " bytes, got " + bytes.length);
      }
      const padded = new Uint8Array(BYTES);
      padded.set(bytes, isLE2 ? 0 : padded.length - bytes.length);
      bytes = padded;
    }
    if (bytes.length !== BYTES)
      throw new Error("Field.fromBytes: expected " + BYTES + " bytes, got " + bytes.length);
    let scalar = isLE2 ? bytesToNumberLE(bytes) : bytesToNumberBE(bytes);
    if (modFromBytes)
      scalar = mod(scalar, ORDER);
    if (!skipValidation) {
      if (!this.isValid(scalar))
        throw new Error("invalid field element: outside of range 0..ORDER");
    }
    return scalar;
  }
  // TODO: we don't need it here, move out to separate fn
  invertBatch(lst) {
    return FpInvertBatch(this, lst, true);
  }
  // We can't move this out because Fp6, Fp12 implement it
  // and it's unclear what to return in there.
  cmov(a, b, condition) {
    abool2(condition, "condition");
    return condition ? b : a;
  }
};
function Field(ORDER, opts = {}) {
  Object.freeze(_Field.prototype);
  return new _Field(ORDER, opts);
}
function getFieldBytesLength(fieldOrder) {
  if (typeof fieldOrder !== "bigint")
    throw new Error("field order must be bigint");
  if (fieldOrder <= _1n2)
    throw new Error("field order must be greater than 1");
  const bitLength = bitLen(fieldOrder - _1n2);
  return Math.ceil(bitLength / 8);
}
function getMinHashLength(fieldOrder) {
  const length = getFieldBytesLength(fieldOrder);
  return length + Math.ceil(length / 2);
}
function mapHashToField(key, fieldOrder, isLE2 = false) {
  abytes2(key);
  abool2(isLE2, "isLE");
  const len = key.length;
  const fieldLen = getFieldBytesLength(fieldOrder);
  const minLen = Math.max(getMinHashLength(fieldOrder), 16);
  if (len < minLen || len > 1024)
    throw new Error("expected " + minLen + "-1024 bytes of input, got " + len);
  const num = isLE2 ? bytesToNumberLE(key) : bytesToNumberBE(key);
  const reduced = mod(num, fieldOrder - _1n2) + _1n2;
  return isLE2 ? numberToBytesLE(reduced, fieldLen) : numberToBytesBE(reduced, fieldLen);
}

// node_modules/@noble/curves/abstract/curve.js
/*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
var _0n3 = /* @__PURE__ */ BigInt(0);
var _1n3 = /* @__PURE__ */ BigInt(1);
var _4n2 = /* @__PURE__ */ BigInt(4);
var BLIND_BYTES = 16;
var BLIND_BITS = 128;
var FW_WINDOW = 5;
var TABLE_BYTES_MAX = /* @__PURE__ */ (() => 2 ** 31)();
function validatePointCons(Point) {
  const pc = Point;
  if (typeof pc !== "function")
    throw new TypeError('"Point" expected constructor, got type=' + typeof Point);
  afunction(pc.fromAffine, "Point.fromAffine");
  afunction(pc.fromBytes, "Point.fromBytes");
  afunction(pc.fromHex, "Point.fromHex");
  aobject(pc.BASE, "Point.BASE");
  aobject(pc.ZERO, "Point.ZERO");
  validateField(pc.Fp);
  validateField(pc.Fn);
}
function normalizeZ(c, points) {
  validatePointCons(c);
  validateMSMPoints(points, c);
  const invertedZs = FpInvertBatch(c.Fp, points.map((p) => p.Z));
  return points.map((p, i) => c.fromAffine(p.toAffine(invertedZs[i])));
}
function validateW(W, bits, min = 1) {
  anumber2(W, "windowSize");
  if (W < min || W > bits)
    throw new RangeError("invalid window size, expected [" + min + ".." + bits + "], got W=" + W);
}
function validateTableBytes(numPoints, fpBytes) {
  const bytes = numPoints * (4 * fpBytes + 128);
  if (bytes > TABLE_BYTES_MAX)
    throw new RangeError("invalid window size: table would need ~" + Math.ceil(bytes / 2 ** 20) + " MiB, max " + TABLE_BYTES_MAX / 2 ** 20 + " MiB");
}
function probeRandomBytes(randomBytes3, length) {
  if (randomBytes3 === void 0)
    return void 0;
  afunction(randomBytes3, "randomBytes");
  try {
    const probe = randomBytes3(length);
    if (!isBytes2(probe) || probe.length !== length)
      return void 0;
  } catch {
    return void 0;
  }
  return randomBytes3;
}
function validateMSMPoints(points, c) {
  aarray(points, "points");
  points.forEach((p, i) => {
    if (!(p instanceof c))
      throw new Error("invalid point at index " + i);
  });
}
function validateMSMScalars(scalars, field, maxScalar) {
  if (!Array.isArray(scalars))
    throw new Error("array of scalars expected");
  scalars.forEach((s, i) => {
    const ok = maxScalar === void 0 ? field.isValid(s) : isPosBig(s) && s < maxScalar;
    if (!ok)
      throw new Error("invalid scalar at index " + i);
  });
}
var pointWindowSizes = /* @__PURE__ */ new WeakMap();
function getWindowSize(P) {
  return pointWindowSizes.get(P) || 1;
}
function oddMultiples(p, size) {
  const dbl = p.double();
  const t = [p];
  for (let j = 1; j < size; j++)
    t.push(t[j - 1].add(dbl));
  return t;
}
function wnafDigits(n, W) {
  const size = 2 ** W;
  const half = size / 2;
  const mask = BigInt(size - 1);
  const d = [];
  while (n > _0n3) {
    let w = 0;
    if (n & _1n3) {
      w = Number(n & mask);
      if (w >= half)
        w -= size;
      n -= BigInt(w);
    }
    d.push(w);
    n >>= _1n3;
  }
  return d;
}
function signedWindowDigits(n, W, windows) {
  const size = 2 ** W;
  const half = size / 2;
  const mask = BigInt(size - 1);
  const shiftBy = BigInt(W);
  const d = [];
  for (let w = 0; w < windows; w++) {
    let v = Number(n & mask);
    n >>= shiftBy;
    if (v > half) {
      v -= size;
      n += _1n3;
    }
    d.push(v);
  }
  if (n !== _0n3)
    throw new Error("invalid wnaf");
  return d;
}
function wnafWalk(zero, tables, digits) {
  let max = 0;
  for (const d of digits)
    max = Math.max(max, d.length);
  let acc = zero;
  for (let bit = max - 1; bit >= 0; bit--) {
    if (bit !== max - 1)
      acc = acc.double();
    for (let i = 0; i < digits.length; i++) {
      const w = digits[i][bit];
      if (w) {
        const item = tables[i][Math.abs(w) - 1 >> 1];
        acc = acc.add(w < 0 ? item.negate() : item);
      }
    }
  }
  return acc;
}
var ScalarMultiplier = class {
  Point;
  BASE;
  ZERO;
  randomBytes;
  wnafPrecomputes = /* @__PURE__ */ new WeakMap();
  baseCanBeBlinded;
  bits;
  // Parametrized with a given Point class (not individual point)
  constructor(Point, randomBytes3) {
    validatePointCons(Point);
    this.randomBytes = probeRandomBytes(randomBytes3, BLIND_BYTES);
    this.Point = Point;
    this.BASE = Point.BASE;
    this.ZERO = Point.ZERO;
    this.bits = Point.Fn.BITS;
  }
  /**
   * Creates a signed fixed-window wNAF precomputation table: for every window w, the
   * multiples `[1..2^(W−1)]⋅2^(w⋅W)⋅P`, flattened. All doublings are baked into the table,
   * so cached multiplication is additions-only. `windows = ceil(bits/W) + 1`: the extra
   * window absorbs the final carry of signed-digit recoding.
   * For a 256-bit curve and W=6, the table is 44⋅32 = 1408 points.
   * @param point - Point instance
   * @param W - window size
   * @param bits - scalar bitlength the table must cover
   */
  buildWnafTable(point, W, bits) {
    const windows = Math.ceil(bits / W) + 1;
    const half = 2 ** (W - 1);
    const comp = [];
    let base = point;
    for (let w = 0; w < windows; w++) {
      let acc = base;
      for (let i = 0; i < half; i++) {
        comp.push(acc);
        acc = acc.add(base);
      }
      base = comp[comp.length - 1].double();
    }
    return { W, bits, windows, comp };
  }
  /**
   * Implements ec multiplication using precomputed signed fixed-window wNAF tables.
   * Constant-time: fixed window count with one table addition per window — zero digits feed
   * the fake accumulator — and no doublings; the lookup scans the whole window slice.
   * Scalar bounds are validated by the public entry points ({@link ScalarMultiplier.mulCT},
   * {@link ScalarMultiplier.mulCTBlinded}, {@link ScalarMultiplier.mulUnsafe});
   * signedWindowDigits throws if `n` exceeds the table.
   * @returns real and fake (for const-time) points
   */
  wnafCachedCT(precomputes, n) {
    const { W, windows, comp } = precomputes;
    const half = 2 ** (W - 1);
    const digits = signedWindowDigits(n, W, windows);
    let p = this.ZERO;
    let f = this.BASE;
    for (let w = 0; w < windows; w++) {
      const digit = digits[w];
      const start = w * half;
      const idx = Math.abs(digit) - 1;
      let sel = comp[start];
      for (let i = 1; i < half; i++)
        sel = i === idx ? comp[start + i] : sel;
      const neg = sel.negate();
      if (digit === 0)
        f = f.add(comp[start]);
      else
        p = p.add(digit < 0 ? neg : sel);
    }
    return { p, f };
  }
  // Cache key is point identity plus (W, bits); at most two entries exist per point (public-width
  // `Fn.BITS` and blinded `Fn.BITS + BLIND_BITS`). Callers must not reuse the same point with
  // incompatible `transform(...)` layouts and expect a separate cache entry.
  getWnafPrecomputes(W, point, bits, transform) {
    let entries = this.wnafPrecomputes.get(point);
    let comp = entries?.find((entry) => entry.W === W && entry.bits === bits);
    if (!comp) {
      comp = this.buildWnafTable(point, W, bits);
      if (typeof transform === "function")
        comp = { ...comp, comp: transform(comp.comp) };
      if (!entries) {
        entries = [];
        this.wnafPrecomputes.set(point, entries);
      }
      entries.push(comp);
    }
    return comp;
  }
  assertPoint(point) {
    if (!(point instanceof this.Point))
      throw new TypeError('"point" expected Point instance, got type=' + typeof point);
  }
  // Shared prologue of the constant-time entry points. Rejects scalar 0: in key/signature-style
  // callers a zero scalar means broken upstream plumbing, and concrete Points already reject it.
  // Uses inRange instead of Fn.isValidNot0: validateField() only certifies the arithmetic subset.
  validateMulInput(point, scalar) {
    this.assertPoint(point);
    if (!inRange(scalar, _1n3, this.Point.Fn.ORDER))
      throw new Error("invalid scalar");
  }
  // Constant-time dispatch shared by mulCT / mulCTBlinded. Un-precomputed points (W===1, e.g.
  // ECDH peer keys) skip building a throwaway cached table in favor of a small fixed-window
  // multiply. `n` must be < 2^bits.
  runCT(point, n, bits, transform) {
    const W = getWindowSize(point);
    if (W === 1)
      return this.fixedWindowCT(point, n, bits);
    return this.wnafCachedCT(this.getWnafPrecomputes(W, point, bits, transform), n);
  }
  mulCT(point, scalar, transform) {
    this.validateMulInput(point, scalar);
    return this.runCT(point, scalar, this.bits, transform);
  }
  mulCTBlinded(point, scalar, transform) {
    this.validateMulInput(point, scalar);
    if (this.randomBytes === void 0)
      throw new Error("randomBytes is required for scalar blinding");
    const bits = this.Point.Fn.BITS + BLIND_BITS;
    const blind = this.randomBytes(BLIND_BYTES);
    if (!isBytes2(blind) || blind.length !== BLIND_BYTES)
      throw new Error("randomBytes returned invalid byte array");
    blind[0] = blind[0] & 63 | 128;
    const n = scalar + bytesToNumberBE(blind) * this.Point.Fn.ORDER;
    return this.runCT(point, n, bits, transform);
  }
  /**
   * Constant-time multiplication `n*point` for an un-precomputed point, via a small fixed window.
   * A cached wNAF table only pays off when reused; a flat 2^FW_WINDOW table (`size-1` adds) is
   * far cheaper to build for a single use. The point-operation sequence is independent of `n`:
   * build the table, then per window exactly FW_WINDOW doublings, a data-oblivious scan over
   * every table entry, and one addition (adds the identity when the window digit is 0 — never
   * skipped).
   *
   * `n` must be `< 2^bits`. Assumes complete addition (adding the identity costs the same as any
   * add), which holds for the Weierstrass/Edwards point types used here. The table is left in
   * projective form (no normalizeZ): normalizing this small a table costs more than the
   * mixed-add savings it would buy for a single multiply.
   * @returns real point `p`; `f` duplicates it only to match {@link wnafCachedCT}'s return shape
   * (this path needs no fake accumulator — its op-count is already scalar-independent).
   */
  fixedWindowCT(point, n, bits) {
    const W = FW_WINDOW;
    const size = 1 << W;
    const mask = bitMask(W);
    const table = new Array(size);
    table[0] = this.ZERO;
    for (let i = 1; i < size; i++)
      table[i] = table[i - 1].add(point);
    const windows = Math.ceil(bits / W);
    let acc = this.ZERO;
    for (let window = windows - 1; window >= 0; window--) {
      if (window !== windows - 1)
        for (let d = 0; d < W; d++)
          acc = acc.double();
      const digit = Number(n >> BigInt(window * W) & mask);
      let sel = table[0];
      for (let i = 1; i < size; i++)
        sel = i === digit ? table[i] : sel;
      acc = acc.add(sel);
    }
    return { p: acc, f: acc };
  }
  shouldBlind(point, cofactor) {
    if (this.randomBytes === void 0)
      return false;
    if (cofactor === _1n3)
      return true;
    if (point !== this.BASE)
      return false;
    if (this.baseCanBeBlinded === void 0)
      this.baseCanBeBlinded = this.mulUnsafe(this.BASE, this.Point.Fn.ORDER).is0();
    return this.baseCanBeBlinded;
  }
  mulSecret(point, scalar, cofactor, transform) {
    return this.shouldBlind(point, cofactor) ? this.mulCTBlinded(point, scalar, transform) : this.mulCT(point, scalar, transform);
  }
  mulUnsafe(point, scalar, transform) {
    this.assertPoint(point);
    if (!isPosBig(scalar))
      throw new Error("invalid scalar");
    const W = getWindowSize(point);
    if (W === 1 || scalar >= this.Point.Fn.ORDER)
      return mulAddUnsafe(this.Point, [point], [scalar], true);
    const precomputes = this.getWnafPrecomputes(W, point, this.bits, transform);
    return this.wnafCachedCT(precomputes, scalar).p;
  }
  // Remembers the window size used for precomputed wNAF multiplication of the given point
  // and drops any previously built tables. Usually only the base point is precomputed.
  // W=1 resets the point to the un-precomputed (table-less) paths.
  // W is additionally capped so tables stay under ~2 GiB ({@link TABLE_BYTES_MAX}).
  setWindowSize(point, W) {
    this.assertPoint(point);
    validateW(W, this.bits);
    const windows = Math.ceil((this.bits + BLIND_BITS) / W) + 1;
    validateTableBytes(windows * 2 ** (W - 1), this.Point.Fp.BYTES);
    pointWindowSizes.set(point, W);
    this.wnafPrecomputes.delete(point);
  }
  // True when a window size is set: tables themselves are built lazily on first multiply.
  hasWindowSize(point) {
    return getWindowSize(point) !== 1;
  }
};
function mulAddUnsafe(c, points, scalars, allowOversized = false) {
  validatePointCons(c);
  validateMSMPoints(points, c);
  abool2(allowOversized, "allowOversized");
  validateMSMScalars(scalars, c.Fn, allowOversized ? c.Fn.ORDER ** _4n2 : void 0);
  if (points.length !== scalars.length)
    throw new Error("arrays of points and scalars must have equal length");
  const tables = points.map((p) => oddMultiples(p, 4));
  const digits = scalars.map((n) => wnafDigits(n, 4));
  return wnafWalk(c.ZERO, tables, digits);
}
function createField(order, field, isLE2) {
  if (field) {
    if (field.ORDER !== order)
      throw new Error("Field.ORDER must match order: Fp == p, Fn == n");
    validateField(field);
    return field;
  } else {
    return Field(order, { isLE: isLE2 });
  }
}
function createCurveFields(type, CURVE, curveOpts = {}, FpFnLE) {
  if (type !== "weierstrass" && type !== "edwards")
    throw new Error('expected curve type "weierstrass" or "edwards"');
  if (FpFnLE === void 0)
    FpFnLE = type === "edwards";
  if (!CURVE || typeof CURVE !== "object")
    throw new Error(`expected valid ${type} CURVE object`);
  validateObject(curveOpts);
  const _b = type === "weierstrass" ? "b" : "d";
  const own = {};
  for (const p of ["p", "n", "h", "Gx", "Gy", "a", _b]) {
    const val = _getOwnOption(CURVE, p);
    if (val !== void 0)
      own[p] = val;
  }
  for (const p of ["p", "n", "h"]) {
    const val = own[p];
    if (!(isPosBig(val) && val !== _0n3))
      throw new Error(`CURVE.${p} must be positive bigint`);
  }
  const Fp = createField(own.p, _getOwnOption(curveOpts, "Fp"), FpFnLE);
  const Fn = createField(own.n, _getOwnOption(curveOpts, "Fn"), FpFnLE);
  for (const p of ["Gx", "Gy", "a", _b]) {
    if (!Fp.isValid(own[p]))
      throw new Error(`CURVE.${p} must be valid field element of CURVE.Fp`);
  }
  CURVE = Object.freeze({ ...CURVE, ...own });
  return { CURVE, Fp, Fn };
}
function createKeygen(randomSecretKey, getPublicKey) {
  return function keygen(seed) {
    const secretKey = randomSecretKey(seed);
    return { secretKey, publicKey: getPublicKey(secretKey) };
  };
}

// node_modules/@noble/hashes/hmac.js
var _HMAC = class {
  oHash;
  iHash;
  blockLen;
  outputLen;
  canXOF = false;
  finished = false;
  destroyed = false;
  constructor(hash, key) {
    ahash(hash);
    abytes(key, void 0, "key");
    this.iHash = hash.create();
    if (typeof this.iHash.update !== "function")
      throw new Error("expected Hash instance");
    this.blockLen = this.iHash.blockLen;
    this.outputLen = this.iHash.outputLen;
    const blockLen = this.blockLen;
    const pad = new Uint8Array(blockLen);
    let hashedKey;
    let oHash;
    try {
      if (key.length > blockLen) {
        const keyHash = hash.create();
        try {
          hashedKey = new Uint8Array(_checkOutputLength(keyHash.outputLen));
          keyHash.update(key).digestInto(hashedKey);
        } finally {
          keyHash.destroy();
        }
      }
      pad.set(hashedKey ?? key);
      for (let i = 0; i < pad.length; i++)
        pad[i] ^= 54;
      this.iHash.update(pad);
      this.oHash = oHash = hash.create();
      for (let i = 0; i < pad.length; i++)
        pad[i] ^= 54 ^ 92;
      oHash.update(pad);
    } catch (error) {
      this.iHash.destroy();
      oHash?.destroy();
      throw error;
    } finally {
      clean(pad);
      if (hashedKey)
        clean(hashedKey);
    }
  }
  update(buf) {
    aexists(this);
    this.iHash.update(buf);
    return this;
  }
  digestInto(out) {
    aexists(this);
    aoutput(out, this);
    this.finished = true;
    const buf = out.subarray(0, this.outputLen);
    this.iHash.digestInto(buf);
    this.oHash.update(buf);
    this.oHash.digestInto(buf);
    this.destroy();
  }
  digest() {
    aexists(this);
    return _digestOutput(this);
  }
  _cloneInto(to) {
    const existing = to;
    to ||= Object.create(Object.getPrototypeOf(this), {});
    const { oHash, iHash, finished, destroyed, blockLen, outputLen, canXOF } = this;
    to = to;
    to.finished = finished;
    to.destroyed = destroyed;
    to.blockLen = blockLen;
    to.outputLen = outputLen;
    to.canXOF = canXOF;
    to.oHash = oHash._cloneInto(existing?.oHash);
    to.iHash = iHash._cloneInto(existing?.iHash);
    return to;
  }
  clone() {
    return this._cloneInto();
  }
  destroy() {
    this.destroyed = true;
    this.oHash.destroy();
    this.iHash.destroy();
  }
};
var hmac = /* @__PURE__ */ (() => {
  const hmac_ = ((hash, key, message) => _hashOnce(new _HMAC(hash, key), message));
  hmac_.create = (hash, key) => new _HMAC(hash, key);
  return hmac_;
})();

// node_modules/@noble/curves/abstract/der.js
/*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
var _0n4 = /* @__PURE__ */ BigInt(0);
var DERErr = class extends Error {
  constructor(m = "") {
    super(m);
  }
};
var _DER = {
  // asn.1 DER encoding utils
  Err: DERErr,
  // Basic building block is TLV (Tag-Length-Value)
  _tlv: {
    encode: (tag, data) => {
      const { Err: E } = _DER;
      asafenumber(tag, "tag");
      if (tag < 0 || tag > 255)
        throw new E("tlv.encode: wrong tag");
      astring(data, "data");
      if (data.length & 1)
        throw new E("tlv.encode: unpadded data");
      const dataLen = data.length / 2;
      const len = numberToHexUnpadded(dataLen);
      if (len.length / 2 & 128)
        throw new E("tlv.encode: long form length too big");
      const lenLen = dataLen > 127 ? numberToHexUnpadded(len.length / 2 | 128) : "";
      const t = numberToHexUnpadded(tag);
      return t + lenLen + len + data;
    },
    // v - value, l - left bytes (unparsed)
    decode(tag, data) {
      const { Err: E } = _DER;
      data = abytes2(data, void 0, "DER data");
      let pos = 0;
      if (tag < 0 || tag > 255)
        throw new E("tlv.decode: wrong tag");
      if (data.length < 2 || data[pos++] !== tag)
        throw new E("tlv.decode: wrong tlv");
      const first = data[pos++];
      const isLong = !!(first & 128);
      let length = 0;
      if (!isLong)
        length = first;
      else {
        const lenLen = first & 127;
        if (!lenLen)
          throw new E("tlv.decode(long): indefinite length not supported");
        if (lenLen > 4)
          throw new E("tlv.decode(long): byte length is too big");
        const lengthBytes = data.subarray(pos, pos + lenLen);
        if (lengthBytes.length !== lenLen)
          throw new E("tlv.decode: length bytes not complete");
        if (lengthBytes[0] === 0)
          throw new E("tlv.decode(long): zero leftmost byte");
        for (const b of lengthBytes)
          length = length << 8 | b;
        pos += lenLen;
        if (length < 128)
          throw new E("tlv.decode(long): not minimal encoding");
      }
      const v = data.subarray(pos, pos + length);
      if (v.length !== length)
        throw new E("tlv.decode: wrong value length");
      return { v, l: data.subarray(pos + length) };
    }
  },
  // https://crypto.stackexchange.com/a/57734 Leftmost bit of first byte is 'negative' flag,
  // since we always use positive integers here. It must always be empty:
  // - add zero byte if exists
  // - if next byte doesn't have a flag, leading zero is not allowed (minimal encoding)
  _int: {
    encode(num) {
      const { Err: E } = _DER;
      abignumber(num);
      if (num < _0n4)
        throw new E("integer: negative integers are not allowed");
      let hex = numberToHexUnpadded(num);
      if (Number.parseInt(hex[0], 16) & 8)
        hex = "00" + hex;
      if (hex.length & 1)
        throw new E("unexpected DER parsing assertion: unpadded hex");
      return hex;
    },
    decode(data) {
      const { Err: E } = _DER;
      if (data.length < 1)
        throw new E("invalid signature integer: empty");
      if (data[0] & 128)
        throw new E("invalid signature integer: negative");
      if (data.length > 1 && data[0] === 0 && !(data[1] & 128))
        throw new E("invalid signature integer: unnecessary leading zero");
      return bytesToNumberBE(data);
    }
  },
  toSig(bytes, maxScalarBytes) {
    const { Err: E, _int: int, _tlv: tlv } = _DER;
    if (maxScalarBytes !== void 0) {
      anumber2(maxScalarBytes, "maxScalarBytes");
      if (maxScalarBytes < 1)
        throw new E("invalid signature: maxScalarBytes must be positive");
    }
    const data = abytes2(bytes, void 0, "signature");
    const { v: seqBytes, l: seqLeftBytes } = tlv.decode(48, data);
    if (seqLeftBytes.length)
      throw new E("invalid signature: left bytes after parsing");
    const { v: rBytes, l: rLeftBytes } = tlv.decode(2, seqBytes);
    const { v: sBytes, l: sLeftBytes } = tlv.decode(2, rLeftBytes);
    if (sLeftBytes.length)
      throw new E("invalid signature: left bytes after parsing");
    if (maxScalarBytes !== void 0 && (rBytes.length > maxScalarBytes || sBytes.length > maxScalarBytes))
      throw new E("invalid signature: integer too large");
    return { r: int.decode(rBytes), s: int.decode(sBytes) };
  },
  hexFromSig(sig) {
    const { _tlv: tlv, _int: int } = _DER;
    validateObject(sig, { r: "bigint", s: "bigint" }, {}, "sig");
    const rs = tlv.encode(2, int.encode(sig.r));
    const ss = tlv.encode(2, int.encode(sig.s));
    const seq = rs + ss;
    return tlv.encode(48, seq);
  }
};
var DER = /* @__PURE__ */ (() => {
  Object.freeze(_DER._tlv);
  Object.freeze(_DER._int);
  return Object.freeze(_DER);
})();

// node_modules/@noble/curves/abstract/weierstrass.js
/*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
var divNearest = (num, den) => (num + (num >= 0 ? den : -den) / _2n2) / den;
function _splitEndoScalar(k, basis, n) {
  aInRange("scalar", k, _0n5, n);
  const [[a1, b1], [a2, b2]] = basis;
  const c1 = divNearest(b2 * k, n);
  const c2 = divNearest(-b1 * k, n);
  let k1 = k - c1 * a1 - c2 * a2;
  let k2 = -c1 * b1 - c2 * b2;
  const k1neg = k1 < _0n5;
  const k2neg = k2 < _0n5;
  if (k1neg)
    k1 = -k1;
  if (k2neg)
    k2 = -k2;
  const MAX_NUM = bitMask(Math.ceil(bitLen(n) / 2)) + _1n4;
  if (k1 < _0n5 || k1 >= MAX_NUM || k2 < _0n5 || k2 >= MAX_NUM) {
    throw new Error("splitScalar (endomorphism): failed for k");
  }
  return { k1neg, k1, k2neg, k2 };
}
function validateSigFormat(format) {
  if (typeof format !== "string")
    throw new TypeError("Signature format must be a string, got type=" + typeof format);
  if (!["compact", "recovered", "der"].includes(format))
    throw new RangeError('Signature format must be "compact", "recovered", or "der"');
  return format;
}
function validateSigOpts(opts, def) {
  validateObject(opts);
  const optsn = {};
  for (let optName of Object.keys(def)) {
    const value = _getOwnOption(opts, optName);
    optsn[optName] = value === void 0 ? def[optName] : value;
  }
  abool2(optsn.lowS, "lowS");
  abool2(optsn.prehash, "prehash");
  if (optsn.format !== void 0)
    validateSigFormat(optsn.format);
  return optsn;
}
var _0n5 = /* @__PURE__ */ BigInt(0);
var _1n4 = /* @__PURE__ */ BigInt(1);
var _2n2 = /* @__PURE__ */ BigInt(2);
var _3n2 = /* @__PURE__ */ BigInt(3);
var _4n3 = /* @__PURE__ */ BigInt(4);
function weierstrass(params, extraOpts = {}) {
  const validated = createCurveFields("weierstrass", params, extraOpts);
  const Fp = validated.Fp;
  const Fn = validated.Fn;
  let CURVE = validated.CURVE;
  const { h: cofactor, n: CURVE_ORDER } = CURVE;
  validateObject(extraOpts, {}, {
    allowInfinityPoint: "boolean",
    clearCofactor: "function",
    isTorsionFree: "function",
    fromBytes: "function",
    toBytes: "function",
    endo: "object",
    randomBytes: "function"
  });
  const endoOpts = _getOwnOption(extraOpts, "endo");
  const allowInfinityPoint = _getOwnOption(extraOpts, "allowInfinityPoint");
  const clearCofactor = _getOwnOption(extraOpts, "clearCofactor");
  const isTorsionFree = _getOwnOption(extraOpts, "isTorsionFree");
  const fromBytes = _getOwnOption(extraOpts, "fromBytes");
  const toBytes = _getOwnOption(extraOpts, "toBytes");
  const randomBytes3 = _getOwnOption(extraOpts, "randomBytes") ?? randomBytes2;
  let endo;
  if (endoOpts) {
    const beta = _getOwnOption(endoOpts, "beta");
    const basises = _getOwnOption(endoOpts, "basises");
    if (!Fp.is0(CURVE.a) || typeof beta !== "bigint" || !Array.isArray(basises)) {
      throw new Error('invalid endo: expected "beta": bigint and "basises": array');
    }
    endo = { beta, basises: basises.map((basis) => [...basis]) };
  }
  const lengths = getWLengths(Fp, Fn);
  function assertCompressionIsSupported() {
    if (!Fp.isOdd)
      throw new Error("compression is not supported: Field does not have .isOdd()");
  }
  function pointToBytes(_c, point, isCompressed) {
    if (point.is0()) {
      if (!allowInfinityPoint)
        throw new RangeError("bad point: ZERO");
      return Uint8Array.of(0);
    }
    const { x, y } = point.toAffine();
    const bx = Fp.toBytes(x);
    abool2(isCompressed, "isCompressed");
    if (isCompressed) {
      assertCompressionIsSupported();
      const hasEvenY = !Fp.isOdd(y);
      return concatBytes2(pprefix(hasEvenY), bx);
    } else {
      return concatBytes2(Uint8Array.of(4), bx, Fp.toBytes(y));
    }
  }
  function pointFromBytes(bytes) {
    abytes2(bytes, void 0, "Point");
    const { publicKey: comp, publicKeyUncompressed: uncomp } = lengths;
    const length = bytes.length;
    const head = bytes[0];
    const tail = bytes.subarray(1);
    if (allowInfinityPoint && length === 1 && head === 0)
      return { x: Fp.ZERO, y: Fp.ZERO };
    if (length === comp && (head === 2 || head === 3)) {
      const x = Fp.fromBytes(tail);
      if (!Fp.isValid(x))
        throw new RangeError("bad point: is not on curve, wrong x");
      const y2 = weierstrassEquation(x);
      let y;
      try {
        y = Fp.sqrt(y2);
      } catch (sqrtError) {
        const err = sqrtError instanceof Error ? ": " + sqrtError.message : "";
        throw new RangeError("bad point: is not on curve, sqrt error" + err);
      }
      if (Fp.is0(y))
        throw new RangeError("bad point: y=0");
      assertCompressionIsSupported();
      const evenY = Fp.isOdd(y);
      const evenH = (head & 1) === 1;
      if (evenH !== evenY)
        y = Fp.neg(y);
      return { x, y };
    } else if (length === uncomp && head === 4) {
      const L = Fp.BYTES;
      const x = Fp.fromBytes(tail.subarray(0, L));
      const y = Fp.fromBytes(tail.subarray(L, L * 2));
      if (!isValidXY(x, y))
        throw new RangeError("bad point: is not on curve");
      if (Fp.is0(y))
        throw new RangeError("bad point: y=0");
      return { x, y };
    } else {
      throw new RangeError(`bad point: got length ${length}, expected compressed=${comp} or uncompressed=${uncomp}`);
    }
  }
  const encodePoint = toBytes === void 0 ? pointToBytes : toBytes;
  const decodePoint = fromBytes === void 0 ? pointFromBytes : fromBytes;
  const b3 = Fp.mul(CURVE.b, _3n2);
  const mulA = Fp.is0(CURVE.a) ? (_) => Fp.ZERO : (x) => Fp.mul(CURVE.a, x);
  const isAm3 = Fp.eql(CURVE.a, Fp.neg(Fp.mul(Fp.ONE, _3n2)));
  const B = CURVE.b;
  function weierstrassEquation(x) {
    const x2 = Fp.sqr(x);
    const x3 = Fp.mul(x2, x);
    return Fp.add(Fp.add(x3, Fp.mul(x, CURVE.a)), CURVE.b);
  }
  function isValidXY(x, y) {
    const left = Fp.sqr(y);
    const right = weierstrassEquation(x);
    return Fp.eql(left, right);
  }
  if (!isValidXY(CURVE.Gx, CURVE.Gy))
    throw new Error("bad curve params: generator point");
  const _4a3 = Fp.mul(Fp.pow(CURVE.a, _3n2), _4n3);
  const _27b2 = Fp.mul(Fp.sqr(CURVE.b), BigInt(27));
  if (Fp.is0(Fp.add(_4a3, _27b2)))
    throw new Error("bad curve params: a or b");
  function acoord(title, n, banZero = false) {
    if (!Fp.isValid(n) || banZero && Fp.is0(n))
      throw new RangeError(`bad point coordinate ${title}`);
    return typeof n === "object" && n !== null ? Fp.create(n) : n;
  }
  function aprjpoint(other) {
    if (!(other instanceof Point))
      throw new Error("Weierstrass Point expected");
  }
  function splitEndoScalarN(k) {
    if (!endo || !endo.basises)
      throw new Error("no endo");
    return _splitEndoScalar(k, endo.basises, Fn.ORDER);
  }
  function pushWnafPair(points, scalars, p, k) {
    if (!Fn.isValid(k))
      throw new RangeError("invalid scalar: out of range");
    if (endo) {
      const { k1neg, k1, k2neg, k2 } = splitEndoScalarN(k);
      const psi = new Point(Fp.mul(p.X, endo.beta), p.Y, p.Z);
      points.push(k1neg ? p.negate() : p, k2neg ? psi.negate() : psi);
      scalars.push(k1, k2);
    } else {
      points.push(p);
      scalars.push(k);
    }
  }
  const validityCache = /* @__PURE__ */ new WeakSet();
  class Point {
    static BASE = new Point(CURVE.Gx, CURVE.Gy, Fp.ONE);
    static ZERO = new Point(Fp.ZERO, Fp.ONE, Fp.ZERO);
    static Fp = Fp;
    static Fn = Fn;
    X;
    Y;
    Z;
    /** Does NOT validate if the point is valid. Use `.assertValidity()`. */
    constructor(X, Y, Z) {
      this.X = acoord("x", X);
      this.Y = acoord("y", Y, true);
      this.Z = acoord("z", Z);
      Object.freeze(this);
    }
    static CURVE() {
      return CURVE;
    }
    /** Does NOT validate if the point is valid. Use `.assertValidity()`. */
    static fromAffine(p) {
      const { x, y } = p || {};
      if (!p || !Fp.isValid(x) || !Fp.isValid(y))
        throw new Error("invalid affine point");
      if (p instanceof Point)
        throw new Error("projective point not allowed");
      if (Fp.is0(x) && Fp.is0(y))
        return Point.ZERO;
      return new Point(x, y, Fp.ONE);
    }
    static fromBytes(bytes) {
      const P = Point.fromAffine(decodePoint(abytes2(bytes, void 0, "point")));
      P.assertValidity();
      return P;
    }
    static fromHex(hex) {
      return Point.fromBytes(hexToBytes2(hex));
    }
    get x() {
      return this.toAffine().x;
    }
    get y() {
      return this.toAffine().y;
    }
    /**
     * @param isLazy - true will defer table computation until the first multiplication
     */
    precompute(windowSize = 6, isLazy = true) {
      abool2(isLazy, "isLazy");
      wnaf.setWindowSize(this, windowSize);
      if (!isLazy)
        this.multiply(_3n2);
      return this;
    }
    // TODO: return `this`
    /** A point on curve is valid if it conforms to equation. */
    assertValidity() {
      const p = this;
      if (p.is0()) {
        if (allowInfinityPoint && Fp.is0(p.X) && Fp.is0(p.Z))
          return;
        throw new RangeError("bad point: ZERO");
      }
      if (validityCache.has(p))
        return;
      const { X, Y, Z } = p;
      const Z2 = Fp.sqr(Z);
      const left = Fp.mul(Fp.sqr(Y), Z);
      const X3 = Fp.mul(Fp.sqr(X), X);
      const right = Fp.add(Fp.add(X3, mulA(Fp.mul(X, Z2))), Fp.mul(CURVE.b, Fp.mul(Z2, Z)));
      if (!Fp.eql(left, right))
        throw new RangeError("bad point: equation left != right");
      if (!p.isTorsionFree())
        throw new RangeError("bad point: not in prime-order subgroup");
      validityCache.add(p);
    }
    hasEvenY() {
      const { y } = this.toAffine();
      if (!Fp.isOdd)
        throw new Error("Field doesn't support isOdd");
      return !Fp.isOdd(y);
    }
    /** Compare one point to another. */
    equals(other) {
      aprjpoint(other);
      const { X: X1, Y: Y1, Z: Z1 } = this;
      const { X: X2, Y: Y2, Z: Z2 } = other;
      const U1 = Fp.eql(Fp.mul(X1, Z2), Fp.mul(X2, Z1));
      const U2 = Fp.eql(Fp.mul(Y1, Z2), Fp.mul(Y2, Z1));
      return U1 && U2;
    }
    /** Flips point to one corresponding to (x, -y) in Affine coordinates. */
    negate() {
      return new Point(this.X, Fp.neg(this.Y), this.Z);
    }
    // Renes-Costello-Batina exception-free doubling formula.
    // There is 30% faster Jacobian formula, but it is not complete.
    // https://eprint.iacr.org/2015/1060, algorithm 3
    // Cost: 8M + 3S + 3*a + 2*b3 + 15add.
    double() {
      const { X: X1, Y: Y1, Z: Z1 } = this;
      if (isAm3) {
        let t02 = Fp.sqr(X1), t12 = Fp.sqr(Y1), t22 = Fp.sqr(Z1);
        let t32 = Fp.mul(X1, Y1);
        t32 = Fp.addN(t32, t32);
        let Z32 = Fp.mul(X1, Z1);
        Z32 = Fp.addN(Z32, Z32);
        let Y32 = Fp.mul(B, t22);
        Y32 = Fp.subN(Y32, Z32);
        let X32 = Fp.addN(Y32, Y32);
        Y32 = Fp.addN(X32, Y32);
        X32 = Fp.subN(t12, Y32);
        Y32 = Fp.addN(t12, Y32);
        Y32 = Fp.mul(X32, Y32);
        X32 = Fp.mul(X32, t32);
        t32 = Fp.addN(t22, t22);
        t22 = Fp.addN(t22, t32);
        Z32 = Fp.mul(B, Z32);
        Z32 = Fp.subN(Z32, t22);
        Z32 = Fp.subN(Z32, t02);
        t32 = Fp.addN(Z32, Z32);
        Z32 = Fp.addN(Z32, t32);
        t32 = Fp.addN(t02, t02);
        t02 = Fp.addN(t32, t02);
        t02 = Fp.subN(t02, t22);
        t02 = Fp.mul(t02, Z32);
        Y32 = Fp.add(Y32, t02);
        t02 = Fp.mul(Y1, Z1);
        t02 = Fp.addN(t02, t02);
        Z32 = Fp.mul(t02, Z32);
        X32 = Fp.sub(X32, Z32);
        Z32 = Fp.mul(t02, t12);
        Z32 = Fp.add(Z32, Z32);
        Z32 = Fp.add(Z32, Z32);
        return new Point(X32, Y32, Z32);
      }
      let X3 = Fp.ZERO, Y3 = Fp.ZERO, Z3 = Fp.ZERO;
      let t0 = Fp.mul(X1, X1);
      let t1 = Fp.mul(Y1, Y1);
      let t2 = Fp.mul(Z1, Z1);
      let t3 = Fp.mul(X1, Y1);
      t3 = Fp.add(t3, t3);
      Z3 = Fp.mul(X1, Z1);
      Z3 = Fp.add(Z3, Z3);
      X3 = mulA(Z3);
      Y3 = Fp.mul(b3, t2);
      Y3 = Fp.add(X3, Y3);
      X3 = Fp.sub(t1, Y3);
      Y3 = Fp.add(t1, Y3);
      Y3 = Fp.mul(X3, Y3);
      X3 = Fp.mul(t3, X3);
      Z3 = Fp.mul(b3, Z3);
      t2 = mulA(t2);
      t3 = Fp.sub(t0, t2);
      t3 = mulA(t3);
      t3 = Fp.add(t3, Z3);
      Z3 = Fp.add(t0, t0);
      t0 = Fp.add(Z3, t0);
      t0 = Fp.add(t0, t2);
      t0 = Fp.mul(t0, t3);
      Y3 = Fp.add(Y3, t0);
      t2 = Fp.mul(Y1, Z1);
      t2 = Fp.add(t2, t2);
      t0 = Fp.mul(t2, t3);
      X3 = Fp.sub(X3, t0);
      Z3 = Fp.mul(t2, t1);
      Z3 = Fp.add(Z3, Z3);
      Z3 = Fp.add(Z3, Z3);
      return new Point(X3, Y3, Z3);
    }
    // Renes-Costello-Batina exception-free addition formula.
    // There is 30% faster Jacobian formula, but it is not complete.
    // https://eprint.iacr.org/2015/1060, algorithm 1
    // Cost: 12M + 0S + 3*a + 3*b3 + 23add.
    add(other) {
      aprjpoint(other);
      const { X: X1, Y: Y1, Z: Z1 } = this;
      const { X: X2, Y: Y2, Z: Z2 } = other;
      if (isAm3) {
        let t02 = Fp.mul(X1, X2), t12 = Fp.mul(Y1, Y2), t22 = Fp.mul(Z1, Z2);
        let t32 = Fp.addN(X1, Y1);
        let t42 = Fp.addN(X2, Y2);
        t32 = Fp.mul(t32, t42);
        t42 = Fp.addN(t02, t12);
        t32 = Fp.subN(t32, t42);
        t42 = Fp.addN(Y1, Z1);
        let X32 = Fp.addN(Y2, Z2);
        t42 = Fp.mul(t42, X32);
        X32 = Fp.addN(t12, t22);
        t42 = Fp.subN(t42, X32);
        X32 = Fp.addN(X1, Z1);
        let Y32 = Fp.addN(X2, Z2);
        X32 = Fp.mul(X32, Y32);
        Y32 = Fp.addN(t02, t22);
        Y32 = Fp.subN(X32, Y32);
        let Z32 = Fp.mul(B, t22);
        X32 = Fp.subN(Y32, Z32);
        Z32 = Fp.addN(X32, X32);
        X32 = Fp.addN(X32, Z32);
        Z32 = Fp.subN(t12, X32);
        X32 = Fp.addN(t12, X32);
        Y32 = Fp.mul(B, Y32);
        t12 = Fp.addN(t22, t22);
        t22 = Fp.addN(t12, t22);
        Y32 = Fp.subN(Y32, t22);
        Y32 = Fp.subN(Y32, t02);
        t12 = Fp.addN(Y32, Y32);
        Y32 = Fp.addN(t12, Y32);
        t12 = Fp.addN(t02, t02);
        t02 = Fp.addN(t12, t02);
        t02 = Fp.subN(t02, t22);
        t12 = Fp.mul(t42, Y32);
        t22 = Fp.mul(t02, Y32);
        Y32 = Fp.mul(X32, Z32);
        Y32 = Fp.add(Y32, t22);
        X32 = Fp.mul(t32, X32);
        X32 = Fp.sub(X32, t12);
        Z32 = Fp.mul(t42, Z32);
        t12 = Fp.mul(t32, t02);
        Z32 = Fp.add(Z32, t12);
        return new Point(X32, Y32, Z32);
      }
      let X3 = Fp.ZERO, Y3 = Fp.ZERO, Z3 = Fp.ZERO;
      let t0 = Fp.mul(X1, X2);
      let t1 = Fp.mul(Y1, Y2);
      let t2 = Fp.mul(Z1, Z2);
      let t3 = Fp.add(X1, Y1);
      let t4 = Fp.add(X2, Y2);
      t3 = Fp.mul(t3, t4);
      t4 = Fp.add(t0, t1);
      t3 = Fp.sub(t3, t4);
      t4 = Fp.add(X1, Z1);
      let t5 = Fp.add(X2, Z2);
      t4 = Fp.mul(t4, t5);
      t5 = Fp.add(t0, t2);
      t4 = Fp.sub(t4, t5);
      t5 = Fp.add(Y1, Z1);
      X3 = Fp.add(Y2, Z2);
      t5 = Fp.mul(t5, X3);
      X3 = Fp.add(t1, t2);
      t5 = Fp.sub(t5, X3);
      Z3 = mulA(t4);
      X3 = Fp.mul(b3, t2);
      Z3 = Fp.add(X3, Z3);
      X3 = Fp.sub(t1, Z3);
      Z3 = Fp.add(t1, Z3);
      Y3 = Fp.mul(X3, Z3);
      t1 = Fp.add(t0, t0);
      t1 = Fp.add(t1, t0);
      t2 = mulA(t2);
      t4 = Fp.mul(b3, t4);
      t1 = Fp.add(t1, t2);
      t2 = Fp.sub(t0, t2);
      t2 = mulA(t2);
      t4 = Fp.add(t4, t2);
      t0 = Fp.mul(t1, t4);
      Y3 = Fp.add(Y3, t0);
      t0 = Fp.mul(t5, t4);
      X3 = Fp.mul(t3, X3);
      X3 = Fp.sub(X3, t0);
      t0 = Fp.mul(t3, t1);
      Z3 = Fp.mul(t5, Z3);
      Z3 = Fp.add(Z3, t0);
      return new Point(X3, Y3, Z3);
    }
    subtract(other) {
      aprjpoint(other);
      return this.add(other.negate());
    }
    is0() {
      return this.equals(Point.ZERO);
    }
    /**
     * Constant time multiplication.
     * Uses precomputed tables (signed fixed-window wNAF) when available.
     * Uses scalar blinding and avoids endomorphism splitting in the secret-scalar path.
     * @param scalar - by which the point would be multiplied
     * @returns New point
     */
    multiply(scalar) {
      if (!Fn.isValidNot0(scalar))
        throw new RangeError("invalid scalar: out of range");
      const { p, f } = wnaf.mulSecret(this, scalar, cofactor, normalize);
      return normalize([p, f])[0];
    }
    /**
     * Non-constant-time multiplication. Uses width-4 wNAF with GLV endomorphism splitting
     * when available (two half-width scalars sharing one halved doubling chain).
     * It's faster, but should only be used when you don't care about
     * an exposed secret key e.g. sig verification, which works over *public* keys.
     */
    multiplyUnsafe(scalar) {
      const p = this;
      const sc = scalar;
      if (!Fn.isValid(sc))
        throw new RangeError("invalid scalar: out of range");
      if (sc === _0n5 || p.is0())
        return Point.ZERO;
      if (sc === _1n4)
        return p;
      if (wnaf.hasWindowSize(this))
        return wnaf.mulUnsafe(p, sc, normalize);
      const points = [];
      const scalars = [];
      pushWnafPair(points, scalars, p, sc);
      return mulAddUnsafe(Point, points, scalars);
    }
    /**
     * Non-constant-time double-scalar multiplication `a⋅this + b⋅other` (Strauss–Shamir).
     * Both walks share one doubling chain via {@link mulAddUnsafe}, and GLV endomorphism
     * (when available) halves the chain again by splitting each scalar into two half-width
     * parts. Used by ECDSA verification and public-key recovery for `R = u1⋅G + u2⋅P`.
     * Only for public scalars.
     */
    mulAddUnsafe(a, other, b) {
      aprjpoint(other);
      const points = [];
      const scalars = [];
      pushWnafPair(points, scalars, this, a);
      pushWnafPair(points, scalars, other, b);
      return mulAddUnsafe(Point, points, scalars);
    }
    /**
     * Converts Projective point to affine (x, y) coordinates.
     * (X, Y, Z) ∋ (x=X/Z, y=Y/Z).
     * @param invertedZ - Z^-1 (inverted zero) - optional, precomputation is useful for invertBatch
     */
    toAffine(invertedZ) {
      const p = this;
      let iz = invertedZ;
      if (iz != null && !Fp.isValid(iz))
        throw new RangeError('"invertedZ" expected valid field element');
      const { X, Y, Z } = p;
      if (Fp.eql(Z, Fp.ONE))
        return { x: X, y: Y };
      const is0 = p.is0();
      if (iz == null)
        iz = is0 ? Fp.ONE : Fp.inv(Z);
      const x = Fp.mul(X, iz);
      const y = Fp.mul(Y, iz);
      const zz = Fp.mul(Z, iz);
      if (is0)
        return { x: Fp.ZERO, y: Fp.ZERO };
      if (!Fp.eql(zz, Fp.ONE))
        throw new Error("invZ was invalid");
      return { x, y };
    }
    /**
     * Checks whether Point is free of torsion elements (is in prime subgroup).
     * Always torsion-free for cofactor=1 curves.
     */
    isTorsionFree() {
      if (cofactor === _1n4)
        return true;
      if (isTorsionFree)
        return isTorsionFree(Point, this);
      return wnaf.mulUnsafe(this, CURVE_ORDER).is0();
    }
    clearCofactor() {
      if (cofactor === _1n4)
        return this;
      if (clearCofactor)
        return clearCofactor(Point, this);
      return cofactor < Fn.ORDER ? this.multiplyUnsafe(cofactor) : wnaf.mulUnsafe(this, cofactor, normalize);
    }
    isSmallOrder() {
      if (cofactor === _1n4)
        return this.is0();
      return this.clearCofactor().is0();
    }
    toBytes(isCompressed = true) {
      abool2(isCompressed, "isCompressed");
      this.assertValidity();
      return encodePoint(Point, this, isCompressed);
    }
    toHex(isCompressed = true) {
      return bytesToHex2(this.toBytes(isCompressed));
    }
    toString() {
      return `<Point ${this.is0() ? "ZERO" : this.toHex()}>`;
    }
  }
  const normalize = (points) => normalizeZ(Point, points);
  const wnaf = new ScalarMultiplier(Point, randomBytes3);
  if (wnaf.bits >= 6)
    Point.BASE.precompute(6);
  Object.freeze(Point.prototype);
  Object.freeze(Point);
  return Point;
}
function pprefix(hasEvenY) {
  return Uint8Array.of(hasEvenY ? 2 : 3);
}
function getWLengths(Fp, Fn) {
  return {
    secretKey: Fn.BYTES,
    publicKey: 1 + Fp.BYTES,
    publicKeyUncompressed: 1 + 2 * Fp.BYTES,
    publicKeyHasPrefix: true,
    // Raw compact `(r || s)` signature width; DER and recovered signatures use
    // different lengths outside this helper.
    signature: 2 * Fn.BYTES
  };
}
function ecdh(Point, ecdhOpts = {}) {
  validatePointCons(Point);
  validateObject(ecdhOpts, {}, { randomBytes: "function" });
  const { Fn } = Point;
  const randomBytes_ = _getOwnOption(ecdhOpts, "randomBytes") ?? randomBytes2;
  const lengths = Object.assign(getWLengths(Point.Fp, Fn), {
    seed: Math.max(getMinHashLength(Fn.ORDER), 16)
  });
  function isValidSecretKey(secretKey) {
    try {
      const num = Fn.fromBytes(secretKey);
      return Fn.isValidNot0(num);
    } catch (error) {
      return false;
    }
  }
  function isValidPublicKey(publicKey, isCompressed) {
    const { publicKey: comp, publicKeyUncompressed } = lengths;
    if (isCompressed !== void 0)
      abool2(isCompressed, "isCompressed");
    try {
      const l = publicKey.length;
      if (isCompressed === true && l !== comp)
        return false;
      if (isCompressed === false && l !== publicKeyUncompressed)
        return false;
      return !Point.fromBytes(publicKey).is0();
    } catch (error) {
      return false;
    }
  }
  function randomSecretKey(seed) {
    seed = seed === void 0 ? randomBytes_(lengths.seed) : seed;
    return mapHashToField(abytes2(seed, lengths.seed, "seed"), Fn.ORDER);
  }
  function getPublicKey(secretKey, isCompressed = true) {
    return Point.BASE.multiply(Fn.fromBytes(secretKey)).toBytes(isCompressed);
  }
  function isProbPub(item) {
    const { secretKey, publicKey, publicKeyUncompressed } = lengths;
    const allowedLengths = Fn._lengths;
    if (!isBytes2(item))
      return void 0;
    const l = abytes2(item, void 0, "key").length;
    const isPub = l === publicKey || l === publicKeyUncompressed;
    const isSec = l === secretKey || !!allowedLengths?.includes(l);
    if (isPub && isSec)
      return void 0;
    return isPub;
  }
  function getSharedSecret(secretKeyA, publicKeyB, isCompressed = true) {
    if (isProbPub(secretKeyA) === true)
      throw new Error("first arg must be private key");
    if (isProbPub(publicKeyB) === false)
      throw new Error("second arg must be public key");
    const s = Fn.fromBytes(secretKeyA);
    const b = Point.fromBytes(publicKeyB);
    if (b.is0())
      throw new Error("invalid public key: point at infinity");
    return b.multiply(s).toBytes(isCompressed);
  }
  const utils = {
    isValidSecretKey,
    isValidPublicKey,
    randomSecretKey
  };
  const keygen = createKeygen(randomSecretKey, getPublicKey);
  Object.freeze(utils);
  Object.freeze(lengths);
  return Object.freeze({ getPublicKey, getSharedSecret, keygen, Point, utils, lengths });
}
function ecdsa(Point, hash, ecdsaOpts = {}) {
  validatePointCons(Point);
  const hash_ = hash;
  ahash(hash_);
  validateObject(ecdsaOpts, {}, {
    hmac: "function",
    lowS: "boolean",
    randomBytes: "function",
    bits2int: "function",
    bits2int_modN: "function"
  });
  const opts = /* @__PURE__ */ Object.create(null);
  for (const k of ["hmac", "lowS", "randomBytes", "bits2int", "bits2int_modN"]) {
    const v = _getOwnOption(ecdsaOpts, k);
    if (v !== void 0)
      opts[k] = v;
  }
  const randomBytes3 = opts.randomBytes === void 0 ? randomBytes2 : opts.randomBytes;
  const hmac2 = opts.hmac === void 0 ? (key, msg) => hmac(hash_, key, msg) : opts.hmac;
  const { Fp, Fn } = Point;
  const { ORDER: CURVE_ORDER, BITS: fnBits } = Fn;
  const blindLength = getMinHashLength(CURVE_ORDER);
  const csprng = probeRandomBytes(randomBytes3, blindLength);
  const { keygen, getPublicKey, getSharedSecret, utils, lengths } = ecdh(Point, opts);
  const defaultSigOpts = {
    prehash: true,
    lowS: typeof opts.lowS === "boolean" ? opts.lowS : true,
    format: "compact",
    extraEntropy: false
  };
  const hasLargeRecoveryLifts = CURVE_ORDER * _2n2 + _1n4 < Fp.ORDER;
  function isBiggerThanHalfOrder(number) {
    const HALF = CURVE_ORDER >> _1n4;
    return number > HALF;
  }
  function validateRS(title, num) {
    if (!Fn.isValidNot0(num))
      throw new Error(`invalid signature ${title}: out of range 1..Point.Fn.ORDER`);
    return num;
  }
  function assertFieldSignIsSupported() {
    if (!Fp.isOdd)
      throw new Error("Field doesn't support isOdd");
  }
  function getRecoveryBit(x, y, r) {
    assertFieldSignIsSupported();
    return (x === r ? 0 : 2) | Number(Fp.isOdd(y));
  }
  function assertRecoverableCurve() {
    if (hasLargeRecoveryLifts)
      throw new Error('"recovered" sig type is not supported for cofactor >2 curves');
  }
  function validateSigLength(bytes, format) {
    validateSigFormat(format);
    const size = lengths.signature;
    const sizer = format === "compact" ? size : format === "recovered" ? size + 1 : void 0;
    return abytes2(bytes, sizer);
  }
  class Signature {
    r;
    s;
    recovery;
    constructor(r, s, recovery) {
      this.r = validateRS("r", r);
      this.s = validateRS("s", s);
      if (recovery != null) {
        assertRecoverableCurve();
        if (![0, 1, 2, 3].includes(recovery))
          throw new Error("invalid recovery id");
        this.recovery = recovery;
      }
      Object.freeze(this);
    }
    static fromBytes(bytes, format = defaultSigOpts.format) {
      validateSigLength(bytes, format);
      let recid;
      if (format === "der") {
        if (bytes.length > 2 * Fn.BYTES + 16)
          throw new DER.Err("invalid signature: DER signature too long");
        const { r: r2, s: s2 } = DER.toSig(abytes2(bytes), Fn.BYTES + 1);
        return new Signature(r2, s2);
      }
      if (format === "recovered") {
        recid = bytes[0];
        format = "compact";
        bytes = bytes.subarray(1);
      }
      const L = lengths.signature / 2;
      const r = bytes.subarray(0, L);
      const s = bytes.subarray(L, L * 2);
      return new Signature(Fn.fromBytes(r), Fn.fromBytes(s), recid);
    }
    static fromHex(hex, format) {
      return this.fromBytes(hexToBytes2(hex), format);
    }
    assertRecovery() {
      const { recovery } = this;
      if (recovery == null)
        throw new Error("invalid recovery id: must be present");
      return recovery;
    }
    addRecoveryBit(recovery) {
      return new Signature(this.r, this.s, recovery);
    }
    // Unlike the top-level helper below, this method expects a digest that has
    // already been hashed to the curve's message representative.
    recoverPublicKey(messageHash) {
      const { r, s } = this;
      const recovery = this.assertRecovery();
      const radj = recovery === 2 || recovery === 3 ? r + CURVE_ORDER : r;
      if (!Fp.isValid(radj))
        throw new Error("invalid recovery id: sig.r+curve.n != R.x");
      const x = Fp.toBytes(radj);
      const R = Point.fromBytes(concatBytes2(pprefix((recovery & 1) === 0), x));
      const ir = Fn.inv(radj);
      const h = bits2int_modN(abytes2(messageHash, void 0, "msgHash"));
      const u1 = Fn.create(-h * ir);
      const u2 = Fn.create(s * ir);
      const Q = Point.BASE.mulAddUnsafe(u1, R, u2);
      if (Q.is0())
        throw new Error("invalid recovery: point at infinify");
      Q.assertValidity();
      return Q;
    }
    // Signatures should be low-s, to prevent malleability.
    hasHighS() {
      return isBiggerThanHalfOrder(this.s);
    }
    toBytes(format = defaultSigOpts.format) {
      validateSigFormat(format);
      if (format === "der")
        return hexToBytes2(DER.hexFromSig(this));
      const { r, s } = this;
      const rb = Fn.toBytes(r);
      const sb = Fn.toBytes(s);
      if (format === "recovered") {
        assertRecoverableCurve();
        return concatBytes2(Uint8Array.of(this.assertRecovery()), rb, sb);
      }
      return concatBytes2(rb, sb);
    }
    toHex(format) {
      return bytesToHex2(this.toBytes(format));
    }
  }
  Object.freeze(Signature.prototype);
  Object.freeze(Signature);
  const bits2int = opts.bits2int === void 0 ? function bits2int_def(bytes) {
    if (bytes.length > 8192)
      throw new Error("input is too large");
    const num = bytesToNumberBE(bytes);
    const delta = bytes.length * 8 - fnBits;
    return delta > 0 ? num >> BigInt(delta) : num;
  } : opts.bits2int;
  const bits2int_modN = opts.bits2int_modN === void 0 ? function bits2int_modN_def(bytes) {
    return Fn.create(bits2int(bytes));
  } : opts.bits2int_modN;
  const ORDER_MASK = bitMask(fnBits);
  function int2octets(num) {
    aInRange("num < 2^" + fnBits, num, _0n5, ORDER_MASK);
    return Fn.toBytes(num);
  }
  function validateMsgAndHash(message, prehash) {
    abytes2(message, void 0, "message");
    return prehash ? abytes2(hash_(message), void 0, "prehashed message") : message;
  }
  function prepSig(message, secretKey, opts2) {
    const { lowS, prehash, extraEntropy, format } = validateSigOpts(opts2, defaultSigOpts);
    message = validateMsgAndHash(message, prehash);
    const h1int = bits2int_modN(message);
    const d = Fn.fromBytes(secretKey);
    if (!Fn.isValidNot0(d))
      throw new Error("invalid private key");
    const seedArgs = [int2octets(d), int2octets(h1int)];
    if (extraEntropy !== false) {
      const e = extraEntropy === true ? randomBytes3(lengths.secretKey) : extraEntropy;
      seedArgs.push(abytes2(e, void 0, "extraEntropy"));
    }
    const seed = concatBytes2(...seedArgs);
    const m = h1int;
    function k2sig(kBytes) {
      const k = bits2int(kBytes);
      if (!Fn.isValidNot0(k))
        return;
      const q = Point.BASE.multiply(k).toAffine();
      const r = Fn.create(q.x);
      if (r === _0n5)
        return;
      let s;
      if (csprng !== void 0) {
        const b = bytesToNumberBE(mapHashToField(csprng(blindLength), CURVE_ORDER));
        const ibk = Fn.inv(Fn.mul(b, k));
        const bm = Fn.mul(b, m);
        const bd = Fn.mul(b, d);
        s = Fn.create(ibk * Fn.create(bm + bd * r));
      } else {
        const ik = invertCt(k, CURVE_ORDER);
        s = Fn.create(ik * Fn.create(m + r * d));
      }
      if (s === _0n5)
        return;
      let recovery = getRecoveryBit(q.x, q.y, r);
      let normS = s;
      if (lowS && isBiggerThanHalfOrder(s)) {
        normS = Fn.neg(s);
        recovery ^= 1;
      }
      return new Signature(r, normS, hasLargeRecoveryLifts ? void 0 : recovery);
    }
    return { seed, k2sig, format };
  }
  function sign(message, secretKey, opts2 = {}) {
    const { seed, k2sig, format } = prepSig(message, secretKey, opts2);
    const drbg = createHmacDrbg(hash_.outputLen, Fn.BYTES, hmac2);
    const sig = drbg(seed, k2sig);
    return sig.toBytes(format);
  }
  let publicKeyLengths;
  function getPublicKeyLengths() {
    if (publicKeyLengths !== void 0)
      return publicKeyLengths;
    const res = [];
    const encodings = [
      [Point.BASE, true],
      [Point.BASE, false],
      [Point.ZERO, true]
    ];
    for (const [p, isCompressed] of encodings) {
      try {
        const len = p.toBytes(isCompressed).length;
        if (!res.includes(len))
          res.push(len);
      } catch {
      }
    }
    return publicKeyLengths = res;
  }
  function verify(signature, message, publicKey, opts2 = {}) {
    const { lowS, prehash, format } = validateSigOpts(opts2, defaultSigOpts);
    publicKey = abytes2(publicKey, void 0, "publicKey");
    const pubLens = getPublicKeyLengths();
    if (!pubLens.includes(publicKey.length))
      throw new RangeError(`"publicKey" expected Uint8Array of length ${pubLens.join(" or ")}, got length=${publicKey.length}`);
    message = validateMsgAndHash(message, prehash);
    if (!isBytes2(signature)) {
      const end = signature instanceof Signature ? ", use sig.toBytes()" : "";
      throw new TypeError("verify expects Uint8Array signature" + end);
    }
    validateSigLength(signature, format);
    try {
      const sig = Signature.fromBytes(signature, format);
      const P = Point.fromBytes(publicKey);
      if (P.is0())
        return false;
      if (lowS && sig.hasHighS())
        return false;
      const { r, s } = sig;
      const h = bits2int_modN(message);
      const is = Fn.inv(s);
      const u1 = Fn.create(h * is);
      const u2 = Fn.create(r * is);
      const R = Point.BASE.mulAddUnsafe(u1, P, u2);
      if (R.is0())
        return false;
      const q = R.toAffine();
      const v = Fn.create(q.x);
      if (v !== r)
        return false;
      if (format === "recovered" && sig.recovery !== getRecoveryBit(q.x, q.y, r))
        return false;
      return true;
    } catch (e) {
      return false;
    }
  }
  function recoverPublicKey(signature, message, opts2 = {}) {
    const { prehash } = validateSigOpts(opts2, defaultSigOpts);
    message = validateMsgAndHash(message, prehash);
    return Signature.fromBytes(signature, "recovered").recoverPublicKey(message).toBytes();
  }
  return Object.freeze({
    keygen,
    getPublicKey,
    getSharedSecret,
    utils,
    lengths,
    Point,
    sign,
    verify,
    recoverPublicKey,
    Signature,
    hash: hash_
  });
}

// node_modules/@noble/curves/secp256k1.js
/*! noble-curves - MIT License (c) 2022 Paul Miller (paulmillr.com) */
var secp256k1_CURVE = {
  p: BigInt("0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2f"),
  n: BigInt("0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141"),
  h: BigInt(1),
  a: BigInt(0),
  b: BigInt(7),
  Gx: BigInt("0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798"),
  Gy: BigInt("0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8")
};
var secp256k1_ENDO = {
  beta: BigInt("0x7ae96a2b657c07106e64479eac3434e99cf0497512f58995c1396c28719501ee"),
  basises: [
    [BigInt("0x3086d221a7d46bcde86c90e49284eb15"), -BigInt("0xe4437ed6010e88286f547fa90abfe4c3")],
    [BigInt("0x114ca50f7a8e2f3f657c1108d9d44cfd8"), BigInt("0x3086d221a7d46bcde86c90e49284eb15")]
  ]
};
var _2n3 = /* @__PURE__ */ BigInt(2);
function sqrtMod(y) {
  const P = secp256k1_CURVE.p;
  const _3n3 = BigInt(3), _6n = BigInt(6), _11n = BigInt(11), _22n = BigInt(22);
  const _23n = BigInt(23), _44n = BigInt(44), _88n = BigInt(88);
  const b2 = y * y * y % P;
  const b3 = b2 * b2 * y % P;
  const b6 = pow2(b3, _3n3, P) * b3 % P;
  const b9 = pow2(b6, _3n3, P) * b3 % P;
  const b11 = pow2(b9, _2n3, P) * b2 % P;
  const b22 = pow2(b11, _11n, P) * b11 % P;
  const b44 = pow2(b22, _22n, P) * b22 % P;
  const b88 = pow2(b44, _44n, P) * b44 % P;
  const b176 = pow2(b88, _88n, P) * b88 % P;
  const b220 = pow2(b176, _44n, P) * b44 % P;
  const b223 = pow2(b220, _3n3, P) * b3 % P;
  const t1 = pow2(b223, _23n, P) * b22 % P;
  const t2 = pow2(t1, _6n, P) * b2 % P;
  const root = pow2(t2, _2n3, P);
  if (!Fpk1.eql(Fpk1.sqr(root), y))
    throw new Error("Cannot find square root");
  return root;
}
var Fpk1 = /* @__PURE__ */ Field(secp256k1_CURVE.p, { sqrt: sqrtMod });
var Pointk1 = /* @__PURE__ */ weierstrass(secp256k1_CURVE, {
  Fp: Fpk1,
  endo: secp256k1_ENDO
});
var secp256k1 = /* @__PURE__ */ ecdsa(Pointk1, sha256);

// node_modules/@noble/hashes/sha3.js
var SHA3_IOTA = /* @__PURE__ */ (() => {
  const t = new Int32Array(48);
  for (let round = 0, R = 1; round < 24; round++) {
    for (let j = 0; j < 7; j++) {
      R = (R << 1 ^ (R >> 7) * 113) & 255;
      if (R & 2) {
        if (j === 0)
          t[round] ^= 1;
        else
          t[round + 24] ^= 1 << (1 << j - 1) - 1;
      }
    }
  }
  return t;
})();
var rotl = (x, s) => x << s | x >>> 32 - s;
function _keccakP1600BI(s, t, rounds = 24) {
  let v;
  let c0, c1, c2, c3, c4;
  let c5, c6, c7, c8, c9;
  let d0, d1, d2, d3, d4;
  let d5, d6, d7, d8, d9;
  let e0, e1, e2, e3, e4;
  c0 = s[0] ^ s[10] ^ s[20] ^ s[30] ^ s[40];
  c1 = s[1] ^ s[11] ^ s[21] ^ s[31] ^ s[41];
  c2 = s[2] ^ s[12] ^ s[22] ^ s[32] ^ s[42];
  c3 = s[3] ^ s[13] ^ s[23] ^ s[33] ^ s[43];
  c4 = s[4] ^ s[14] ^ s[24] ^ s[34] ^ s[44];
  c5 = s[5] ^ s[15] ^ s[25] ^ s[35] ^ s[45];
  c6 = s[6] ^ s[16] ^ s[26] ^ s[36] ^ s[46];
  c7 = s[7] ^ s[17] ^ s[27] ^ s[37] ^ s[47];
  c8 = s[8] ^ s[18] ^ s[28] ^ s[38] ^ s[48];
  c9 = s[9] ^ s[19] ^ s[29] ^ s[39] ^ s[49];
  const start = 24 - rounds;
  for (let round = start & ~1; round < 24; round++) {
    if (round < start)
      t.set(s);
    else {
      const a = s, b = t;
      d0 = rotl(c3, 1) ^ c8;
      d1 = c2 ^ c9;
      d2 = rotl(c5, 1) ^ c0;
      d3 = c4 ^ c1;
      d4 = rotl(c7, 1) ^ c2;
      d5 = c6 ^ c3;
      d6 = rotl(c9, 1) ^ c4;
      d7 = c8 ^ c5;
      d8 = rotl(c1, 1) ^ c6;
      d9 = c0 ^ c7;
      e0 = a[0] ^ d0;
      e1 = rotl(a[12] ^ d2, 22);
      e2 = rotl(a[25] ^ d5, 22);
      e3 = rotl(a[37] ^ d7, 11);
      e4 = rotl(a[48] ^ d8, 7);
      v = e0 ^ e1 & e2 ^ SHA3_IOTA[round];
      b[0] = v;
      c0 = v;
      v = e1 ^ ~e2 & e3;
      b[2] = v;
      c2 = v;
      v = ~e2 ^ (e3 | e4);
      b[4] = v;
      c4 = v;
      v = e3 ^ e4 & e0;
      b[6] = v;
      c6 = v;
      v = e4 ^ (e0 | e1);
      b[8] = v;
      c8 = v;
      e0 = rotl(a[6] ^ d6, 14);
      e1 = rotl(a[18] ^ d8, 10);
      e2 = rotl(a[21] ^ d1, 2);
      e3 = rotl(a[33] ^ d3, 23);
      e4 = rotl(a[45] ^ d5, 31);
      v = e0 ^ e1 & e2;
      b[10] = v;
      c0 ^= v;
      v = e1 ^ (e2 | e3);
      b[12] = v;
      c2 ^= v;
      v = e2 ^ (~e3 | e4);
      b[14] = v;
      c4 ^= v;
      v = e3 ^ e4 & e0;
      b[16] = v;
      c6 ^= v;
      v = e4 ^ (e0 | e1);
      b[18] = v;
      c8 ^= v;
      e0 = rotl(a[3] ^ d3, 1);
      e1 = rotl(a[14] ^ d4, 3);
      e2 = rotl(a[27] ^ d7, 13);
      e3 = rotl(a[38] ^ d8, 4);
      e4 = rotl(a[40] ^ d0, 9);
      v = e0 ^ e1 & e2;
      b[20] = v;
      c0 ^= v;
      v = e1 ^ (e2 | e3);
      b[22] = v;
      c2 ^= v;
      v = e2 ^ e3 & e4;
      b[24] = v;
      c4 ^= v;
      v = e3 ^ (e4 | ~e0);
      b[26] = v;
      c6 ^= v;
      v = e4 ^ (e0 | e1);
      b[28] = v;
      c8 ^= v;
      e0 = rotl(a[9] ^ d9, 14);
      e1 = rotl(a[10] ^ d0, 18);
      e2 = rotl(a[22] ^ d2, 5);
      e3 = rotl(a[35] ^ d5, 8);
      e4 = rotl(a[46] ^ d6, 28);
      v = e0 ^ (e1 | e2);
      b[30] = v;
      c0 ^= v;
      v = e1 ^ e2 & ~e3;
      b[32] = v;
      c2 ^= v;
      v = e2 ^ e3 & e4;
      b[34] = v;
      c4 ^= v;
      v = e3 ^ (e4 | e0);
      b[36] = v;
      c6 ^= v;
      v = e4 ^ e0 & e1;
      b[38] = v;
      c8 ^= v;
      e0 = rotl(a[4] ^ d4, 31);
      e1 = rotl(a[17] ^ d7, 28);
      e2 = rotl(a[29] ^ d9, 20);
      e3 = rotl(a[31] ^ d1, 21);
      e4 = rotl(a[42] ^ d2, 1);
      v = e0 ^ e1 & e2;
      b[40] = v;
      c0 ^= v;
      v = e1 ^ (e2 | ~e3);
      b[42] = v;
      c2 ^= v;
      v = e2 ^ (e3 | e4);
      b[44] = v;
      c4 ^= v;
      v = e3 ^ e4 & e0;
      b[46] = v;
      c6 ^= v;
      v = e4 ^ (e0 | e1);
      b[48] = v;
      c8 ^= v;
      e0 = a[1] ^ d1;
      e1 = rotl(a[13] ^ d3, 22);
      e2 = rotl(a[24] ^ d4, 21);
      e3 = rotl(a[36] ^ d6, 10);
      e4 = rotl(a[49] ^ d9, 7);
      v = e0 ^ e1 & e2 ^ SHA3_IOTA[round + 24];
      b[1] = v;
      c1 = v;
      v = e1 ^ ~e2 & e3;
      b[3] = v;
      c3 = v;
      v = ~e2 ^ (e3 | e4);
      b[5] = v;
      c5 = v;
      v = e3 ^ e4 & e0;
      b[7] = v;
      c7 = v;
      v = e4 ^ (e0 | e1);
      b[9] = v;
      c9 = v;
      e0 = rotl(a[7] ^ d7, 14);
      e1 = rotl(a[19] ^ d9, 10);
      e2 = rotl(a[20] ^ d0, 1);
      e3 = rotl(a[32] ^ d2, 22);
      e4 = rotl(a[44] ^ d4, 30);
      v = e0 ^ e1 & e2;
      b[11] = v;
      c1 ^= v;
      v = e1 ^ (e2 | e3);
      b[13] = v;
      c3 ^= v;
      v = e2 ^ (~e3 | e4);
      b[15] = v;
      c5 ^= v;
      v = e3 ^ e4 & e0;
      b[17] = v;
      c7 ^= v;
      v = e4 ^ (e0 | e1);
      b[19] = v;
      c9 ^= v;
      e0 = a[2] ^ d2;
      e1 = rotl(a[15] ^ d5, 3);
      e2 = rotl(a[26] ^ d6, 12);
      e3 = rotl(a[39] ^ d9, 4);
      e4 = rotl(a[41] ^ d1, 9);
      v = e0 ^ e1 & e2;
      b[21] = v;
      c1 ^= v;
      v = e1 ^ (e2 | e3);
      b[23] = v;
      c3 ^= v;
      v = e2 ^ e3 & e4;
      b[25] = v;
      c5 ^= v;
      v = e3 ^ (e4 | ~e0);
      b[27] = v;
      c7 ^= v;
      v = e4 ^ (e0 | e1);
      b[29] = v;
      c9 ^= v;
      e0 = rotl(a[8] ^ d8, 13);
      e1 = rotl(a[11] ^ d1, 18);
      e2 = rotl(a[23] ^ d3, 5);
      e3 = rotl(a[34] ^ d4, 7);
      e4 = rotl(a[47] ^ d7, 28);
      v = e0 ^ (e1 | e2);
      b[31] = v;
      c1 ^= v;
      v = e1 ^ e2 & ~e3;
      b[33] = v;
      c3 ^= v;
      v = e2 ^ e3 & e4;
      b[35] = v;
      c5 ^= v;
      v = e3 ^ (e4 | e0);
      b[37] = v;
      c7 ^= v;
      v = e4 ^ e0 & e1;
      b[39] = v;
      c9 ^= v;
      e0 = rotl(a[5] ^ d5, 31);
      e1 = rotl(a[16] ^ d6, 27);
      e2 = rotl(a[28] ^ d8, 19);
      e3 = rotl(a[30] ^ d0, 20);
      e4 = rotl(a[43] ^ d3, 1);
      v = e0 ^ e1 & e2;
      b[41] = v;
      c1 ^= v;
      v = e1 ^ (e2 | ~e3);
      b[43] = v;
      c3 ^= v;
      v = e2 ^ (e3 | e4);
      b[45] = v;
      c5 ^= v;
      v = e3 ^ e4 & e0;
      b[47] = v;
      c7 ^= v;
      v = e4 ^ (e0 | e1);
      b[49] = v;
      c9 ^= v;
    }
    round++;
    {
      const a = t, b = s;
      d0 = rotl(c3, 1) ^ c8;
      d1 = c2 ^ c9;
      d2 = rotl(c5, 1) ^ c0;
      d3 = c4 ^ c1;
      d4 = rotl(c7, 1) ^ c2;
      d5 = c6 ^ c3;
      d6 = rotl(c9, 1) ^ c4;
      d7 = c8 ^ c5;
      d8 = rotl(c1, 1) ^ c6;
      d9 = c0 ^ c7;
      e0 = a[0] ^ d0;
      e1 = rotl(a[12] ^ d2, 22);
      e2 = rotl(a[25] ^ d5, 22);
      e3 = rotl(a[37] ^ d7, 11);
      e4 = rotl(a[48] ^ d8, 7);
      v = e0 ^ e1 & e2 ^ SHA3_IOTA[round];
      b[0] = v;
      c0 = v;
      v = e1 ^ ~e2 & e3;
      b[2] = v;
      c2 = v;
      v = ~e2 ^ (e3 | e4);
      b[4] = v;
      c4 = v;
      v = e3 ^ e4 & e0;
      b[6] = v;
      c6 = v;
      v = e4 ^ (e0 | e1);
      b[8] = v;
      c8 = v;
      e0 = rotl(a[6] ^ d6, 14);
      e1 = rotl(a[18] ^ d8, 10);
      e2 = rotl(a[21] ^ d1, 2);
      e3 = rotl(a[33] ^ d3, 23);
      e4 = rotl(a[45] ^ d5, 31);
      v = e0 ^ e1 & e2;
      b[10] = v;
      c0 ^= v;
      v = e1 ^ (e2 | e3);
      b[12] = v;
      c2 ^= v;
      v = e2 ^ (~e3 | e4);
      b[14] = v;
      c4 ^= v;
      v = e3 ^ e4 & e0;
      b[16] = v;
      c6 ^= v;
      v = e4 ^ (e0 | e1);
      b[18] = v;
      c8 ^= v;
      e0 = rotl(a[3] ^ d3, 1);
      e1 = rotl(a[14] ^ d4, 3);
      e2 = rotl(a[27] ^ d7, 13);
      e3 = rotl(a[38] ^ d8, 4);
      e4 = rotl(a[40] ^ d0, 9);
      v = e0 ^ e1 & e2;
      b[20] = v;
      c0 ^= v;
      v = e1 ^ (e2 | e3);
      b[22] = v;
      c2 ^= v;
      v = e2 ^ e3 & e4;
      b[24] = v;
      c4 ^= v;
      v = e3 ^ (e4 | ~e0);
      b[26] = v;
      c6 ^= v;
      v = e4 ^ (e0 | e1);
      b[28] = v;
      c8 ^= v;
      e0 = rotl(a[9] ^ d9, 14);
      e1 = rotl(a[10] ^ d0, 18);
      e2 = rotl(a[22] ^ d2, 5);
      e3 = rotl(a[35] ^ d5, 8);
      e4 = rotl(a[46] ^ d6, 28);
      v = e0 ^ (e1 | e2);
      b[30] = v;
      c0 ^= v;
      v = e1 ^ e2 & ~e3;
      b[32] = v;
      c2 ^= v;
      v = e2 ^ e3 & e4;
      b[34] = v;
      c4 ^= v;
      v = e3 ^ (e4 | e0);
      b[36] = v;
      c6 ^= v;
      v = e4 ^ e0 & e1;
      b[38] = v;
      c8 ^= v;
      e0 = rotl(a[4] ^ d4, 31);
      e1 = rotl(a[17] ^ d7, 28);
      e2 = rotl(a[29] ^ d9, 20);
      e3 = rotl(a[31] ^ d1, 21);
      e4 = rotl(a[42] ^ d2, 1);
      v = e0 ^ e1 & e2;
      b[40] = v;
      c0 ^= v;
      v = e1 ^ (e2 | ~e3);
      b[42] = v;
      c2 ^= v;
      v = e2 ^ (e3 | e4);
      b[44] = v;
      c4 ^= v;
      v = e3 ^ e4 & e0;
      b[46] = v;
      c6 ^= v;
      v = e4 ^ (e0 | e1);
      b[48] = v;
      c8 ^= v;
      e0 = a[1] ^ d1;
      e1 = rotl(a[13] ^ d3, 22);
      e2 = rotl(a[24] ^ d4, 21);
      e3 = rotl(a[36] ^ d6, 10);
      e4 = rotl(a[49] ^ d9, 7);
      v = e0 ^ e1 & e2 ^ SHA3_IOTA[round + 24];
      b[1] = v;
      c1 = v;
      v = e1 ^ ~e2 & e3;
      b[3] = v;
      c3 = v;
      v = ~e2 ^ (e3 | e4);
      b[5] = v;
      c5 = v;
      v = e3 ^ e4 & e0;
      b[7] = v;
      c7 = v;
      v = e4 ^ (e0 | e1);
      b[9] = v;
      c9 = v;
      e0 = rotl(a[7] ^ d7, 14);
      e1 = rotl(a[19] ^ d9, 10);
      e2 = rotl(a[20] ^ d0, 1);
      e3 = rotl(a[32] ^ d2, 22);
      e4 = rotl(a[44] ^ d4, 30);
      v = e0 ^ e1 & e2;
      b[11] = v;
      c1 ^= v;
      v = e1 ^ (e2 | e3);
      b[13] = v;
      c3 ^= v;
      v = e2 ^ (~e3 | e4);
      b[15] = v;
      c5 ^= v;
      v = e3 ^ e4 & e0;
      b[17] = v;
      c7 ^= v;
      v = e4 ^ (e0 | e1);
      b[19] = v;
      c9 ^= v;
      e0 = a[2] ^ d2;
      e1 = rotl(a[15] ^ d5, 3);
      e2 = rotl(a[26] ^ d6, 12);
      e3 = rotl(a[39] ^ d9, 4);
      e4 = rotl(a[41] ^ d1, 9);
      v = e0 ^ e1 & e2;
      b[21] = v;
      c1 ^= v;
      v = e1 ^ (e2 | e3);
      b[23] = v;
      c3 ^= v;
      v = e2 ^ e3 & e4;
      b[25] = v;
      c5 ^= v;
      v = e3 ^ (e4 | ~e0);
      b[27] = v;
      c7 ^= v;
      v = e4 ^ (e0 | e1);
      b[29] = v;
      c9 ^= v;
      e0 = rotl(a[8] ^ d8, 13);
      e1 = rotl(a[11] ^ d1, 18);
      e2 = rotl(a[23] ^ d3, 5);
      e3 = rotl(a[34] ^ d4, 7);
      e4 = rotl(a[47] ^ d7, 28);
      v = e0 ^ (e1 | e2);
      b[31] = v;
      c1 ^= v;
      v = e1 ^ e2 & ~e3;
      b[33] = v;
      c3 ^= v;
      v = e2 ^ e3 & e4;
      b[35] = v;
      c5 ^= v;
      v = e3 ^ (e4 | e0);
      b[37] = v;
      c7 ^= v;
      v = e4 ^ e0 & e1;
      b[39] = v;
      c9 ^= v;
      e0 = rotl(a[5] ^ d5, 31);
      e1 = rotl(a[16] ^ d6, 27);
      e2 = rotl(a[28] ^ d8, 19);
      e3 = rotl(a[30] ^ d0, 20);
      e4 = rotl(a[43] ^ d3, 1);
      v = e0 ^ e1 & e2;
      b[41] = v;
      c1 ^= v;
      v = e1 ^ (e2 | ~e3);
      b[43] = v;
      c3 ^= v;
      v = e2 ^ (e3 | e4);
      b[45] = v;
      c5 ^= v;
      v = e3 ^ e4 & e0;
      b[47] = v;
      c7 ^= v;
      v = e4 ^ (e0 | e1);
      b[49] = v;
      c9 ^= v;
    }
  }
}
function unshuffle32(x) {
  let t = (x ^ x >>> 1) & 572662306;
  x ^= t ^ t << 1;
  t = (x ^ x >>> 2) & 202116108;
  x ^= t ^ t << 2;
  t = (x ^ x >>> 4) & 15728880;
  x ^= t ^ t << 4;
  t = (x ^ x >>> 8) & 65280;
  return x ^ t ^ t << 8;
}
function shuffle32(x) {
  let t = (x ^ x >>> 8) & 65280;
  x ^= t ^ t << 8;
  t = (x ^ x >>> 4) & 15728880;
  x ^= t ^ t << 4;
  t = (x ^ x >>> 2) & 202116108;
  x ^= t ^ t << 2;
  t = (x ^ x >>> 1) & 572662306;
  return x ^ t ^ t << 1;
}
function toBI(s, words) {
  for (let i = 0; i < words; i += 2) {
    const lo = unshuffle32(s[i]);
    const hi = unshuffle32(s[i + 1]);
    s[i] = lo & 65535 | hi << 16;
    s[i + 1] = lo >>> 16 | hi & 4294901760;
  }
}
function fromBI(s, words) {
  for (let i = 0; i < words; i += 2) {
    const ev = s[i];
    const od = s[i + 1];
    s[i] = shuffle32(ev & 65535 | od << 16);
    s[i + 1] = shuffle32(ev >>> 16 | od & 4294901760);
  }
}
function flipLC(s) {
  s[2] = ~s[2];
  s[3] = ~s[3];
  s[14] = ~s[14];
  s[15] = ~s[15];
  s[16] = ~s[16];
  s[17] = ~s[17];
  s[28] = ~s[28];
  s[29] = ~s[29];
  s[34] = ~s[34];
  s[35] = ~s[35];
  s[44] = ~s[44];
  s[45] = ~s[45];
}
var SHA3_SCRATCH = /* @__PURE__ */ new Int32Array(50);
function wipeScratch() {
  for (let i = 0; i < 50; i++)
    SHA3_SCRATCH[i] = 0;
}
function keccakP1600(s, rounds) {
  toBI(s, 50);
  flipLC(s);
  _keccakP1600BI(s, SHA3_SCRATCH, rounds);
  flipLC(s);
  fromBI(s, 50);
  wipeScratch();
}
function absorbBlocksBI(s, data, offset, blocks, rateWords, rounds) {
  toBI(s, 50);
  flipLC(s);
  for (let b = 0; b < blocks; b++, offset += rateWords) {
    for (let i = 0; i < rateWords; i += 2) {
      const lo = unshuffle32(data[offset + i]);
      const hi = unshuffle32(data[offset + i + 1]);
      s[i] ^= lo & 65535 | hi << 16;
      s[i + 1] ^= lo >>> 16 | hi & 4294901760;
    }
    _keccakP1600BI(s, SHA3_SCRATCH, rounds);
  }
  flipLC(s);
  fromBI(s, 50);
  wipeScratch();
}
var setBytes = Uint8Array.prototype.set;
function keccakOneShotCore(input, len, suffix, blockLen, outputLen, state, state32, stateI32) {
  for (let i = 0; i < len; i++)
    state[i] = input[i];
  state[len] ^= suffix;
  const inWords = (len >>> 3) + 1 << 1;
  const lastInTail = len >= blockLen - 8;
  if (lastInTail)
    state[blockLen - 1] ^= 128;
  swap32IfBE(state32);
  toBI(stateI32, inWords);
  if (!lastInTail)
    stateI32[(blockLen >>> 2) - 1] = -2147483648;
  flipLC(stateI32);
  _keccakP1600BI(stateI32, SHA3_SCRATCH, 24);
  flipLC(stateI32);
  fromBI(stateI32, outputLen + 7 >>> 3 << 1);
  swap32IfBE(state32);
  wipeScratch();
  const out = new Uint8Array(outputLen);
  for (let i = 0; i < outputLen; i++)
    out[i] = state[i];
  return out;
}
var KeccakFixed = class _KeccakFixed {
  state;
  pos = 0;
  posOut = 0;
  finished = false;
  state32;
  stateI32;
  destroyed = false;
  blockLen;
  suffix;
  outputLen;
  canXOF = false;
  constructor(blockLen, suffix, outputLen) {
    this.blockLen = blockLen;
    this.suffix = suffix;
    this.outputLen = outputLen;
    const buffer = new ArrayBuffer(200);
    this.state = new Uint8Array(buffer);
    this.state32 = new Uint32Array(buffer);
    this.stateI32 = new Int32Array(buffer);
  }
  clone() {
    return this._cloneInto();
  }
  keccak() {
    const { state32 } = this;
    swap32IfBE(state32);
    keccakP1600(this.stateI32, 24);
    swap32IfBE(state32);
    this.posOut = 0;
    this.pos = 0;
  }
  update(data) {
    aexists(this);
    abytes(data);
    const { blockLen, state, stateI32 } = this;
    const len = data.length;
    const blockLen32 = blockLen >>> 2;
    const dataI32 = data.byteOffset % 4 === 0 && len >= blockLen ? _i32(data) : void 0;
    for (let pos = 0; pos < len; ) {
      if (dataI32 !== void 0 && this.pos === 0 && pos % 4 === 0 && len - pos >= blockLen) {
        const blocks = Math.floor((len - pos) / blockLen);
        if (isLE && blocks >= 2) {
          absorbBlocksBI(stateI32, dataI32, pos / 4, blocks, blockLen32, 24);
          pos += blocks * blockLen;
          this.posOut = 0;
          continue;
        }
        for (let i = 0, o = pos / 4; i < blockLen32; i++)
          stateI32[i] ^= dataI32[o + i];
        pos += blockLen;
        this.keccak();
        continue;
      }
      const take = Math.min(blockLen - this.pos, len - pos);
      for (let i = 0; i < take; i++)
        state[this.pos++] ^= data[pos++];
      if (this.pos === blockLen)
        this.keccak();
    }
    return this;
  }
  digestInto(out) {
    aexists(this);
    aoutput(out, this);
    this.finished = true;
    const { state, suffix, pos, blockLen, outputLen } = this;
    state[pos] ^= suffix;
    state[blockLen - 1] ^= 128;
    this.keccak();
    for (let i = 0; i < outputLen; i++)
      out[i] = state[i];
    this.destroy();
  }
  digest() {
    aexists(this);
    const out = new Uint8Array(this.outputLen);
    this.digestInto(out);
    return out;
  }
  destroy() {
    this.destroyed = true;
    this.state.fill(0);
  }
  _cloneInto(to) {
    const { blockLen, suffix, outputLen } = this;
    to ||= new _KeccakFixed(blockLen, suffix, outputLen);
    to.blockLen = blockLen;
    to.state32.set(this.state32);
    to.pos = this.pos;
    to.posOut = this.posOut;
    to.finished = this.finished;
    to.suffix = suffix;
    to.outputLen = outputLen;
    to.destroyed = this.destroyed;
    return to;
  }
};
var genKeccak = (suffix, blockLen, outputLen, info) => {
  const stateful = _createHasher(() => new KeccakFixed(blockLen, suffix, outputLen), info);
  const buf = new ArrayBuffer(200);
  const sharedState = new Uint8Array(buf);
  const sharedState32 = new Uint32Array(buf);
  const sharedStateI32 = new Int32Array(buf);
  let busy = false;
  const hashOneShot = (input, len) => {
    const shared = !busy;
    const b = shared ? buf : new ArrayBuffer(200);
    const state = shared ? sharedState : new Uint8Array(b);
    const state32 = shared ? sharedState32 : new Uint32Array(b);
    const stateI32 = shared ? sharedStateI32 : new Int32Array(b);
    if (shared)
      busy = true;
    try {
      return keccakOneShotCore(input, len, suffix, blockLen, outputLen, state, state32, stateI32);
    } finally {
      for (let i = 0; i < 50; i++)
        stateI32[i] = 0;
      if (shared)
        busy = false;
    }
  };
  return _wrapShortHash(stateful, blockLen - 1, hashOneShot);
};
var keccak_256 = /* @__PURE__ */ genKeccak(1, 136, 32);

// src/worker/signature.js
var text2 = new TextEncoder();
var BASE58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
var isEvmAddress = (value) => /^0x[0-9a-fA-F]{40}$/.test(value);
var isSolanaAddress = (value) => {
  try {
    return typeof value === "string" && value.length <= 44 && decodeBase58(value).length === 32;
  } catch {
    return false;
  }
};
function decodeBase58(value) {
  const bytes = [];
  for (const char of value) {
    let carry = BASE58.indexOf(char);
    if (carry < 0) throw new Error("Not base58.");
    for (let i = 0; i < bytes.length; i++) {
      carry += bytes[i] * 58;
      bytes[i] = carry & 255;
      carry >>= 8;
    }
    while (carry) {
      bytes.push(carry & 255);
      carry >>= 8;
    }
  }
  for (const char of value) {
    if (char !== "1") break;
    bytes.push(0);
  }
  return new Uint8Array(bytes.reverse());
}
function checksumAddress(address2) {
  const plain = address2.slice(2).toLowerCase();
  const hash = toHex(keccak_256(text2.encode(plain)));
  return "0x" + [...plain].map((c, i) => parseInt(hash[i], 16) > 7 ? c.toUpperCase() : c).join("");
}
function recoverEvmAddress(message, signature) {
  const bytes = fromHex(signature.replace(/^0x/, ""));
  if (bytes.length !== 65) return null;
  const recovery = bytes[64] >= 27 ? bytes[64] - 27 : bytes[64];
  if (recovery > 1) return null;
  const body = text2.encode(message);
  const prefix = text2.encode(`Ethereum Signed Message:
${body.length}`);
  const digest = keccak_256(new Uint8Array([...prefix, ...body]));
  try {
    const publicKey = secp256k1.Signature.fromBytes(bytes.slice(0, 64), "compact").addRecoveryBit(recovery).recoverPublicKey(digest).toBytes(false);
    return "0x" + toHex(keccak_256(publicKey.slice(1)).slice(-20));
  } catch {
    return null;
  }
}
async function verifySolana(message, signature, address2) {
  try {
    const key = await crypto.subtle.importKey("raw", decodeBase58(address2), "Ed25519", false, ["verify"]);
    return await crypto.subtle.verify("Ed25519", key, fromHex(signature), text2.encode(message));
  } catch {
    return false;
  }
}
async function verifyWallet({ kind, address: address2, message, signature }) {
  if (!/^(0x)?([0-9a-f]{2})+$/i.test(signature)) return false;
  return kind === "evm" ? recoverEvmAddress(message, signature) === address2.toLowerCase() : verifySolana(message, signature, address2);
}

// src/worker/routes/wallet.js
var CHALLENGE_SECONDS = 300;
var isoTime = (seconds) => new Date(seconds * 1e3).toISOString();
function signInMessage({ kind, address: address2, url, nonce, issued, expires }) {
  const network = kind === "evm" ? "Ethereum" : "Solana";
  return [
    `${url.host} wants you to sign in with your ${network} account:`,
    address2,
    "",
    "Sign in to Splyce. This is free and sends no transaction.",
    "",
    `URI: ${url.origin}`,
    "Version: 1",
    `Chain ID: ${kind === "evm" ? 1 : "mainnet"}`,
    `Nonce: ${nonce}`,
    `Issued At: ${isoTime(issued)}`,
    `Expiration Time: ${isoTime(expires)}`
  ].join("\n");
}
async function postChallenge({ db, url, input }) {
  const { kind } = input;
  check(kind === "evm" || kind === "solana", "Unknown wallet type.");
  const valid = kind === "evm" ? isEvmAddress(input.address) : isSolanaAddress(input.address);
  check(valid, "This wallet address is not valid.");
  const address2 = kind === "evm" ? checksumAddress(input.address) : input.address;
  const nonce = randomHex(12);
  const issued = now();
  const expires = issued + CHALLENGE_SECONDS;
  const message = signInMessage({ kind, address: address2, url, nonce, issued, expires });
  await run(db, `DELETE FROM hw_challenges WHERE expires<?`, issued);
  await run(
    db,
    `INSERT INTO hw_challenges(nonce,kind,addr,message,expires) VALUES(?,?,?,?,?)`,
    nonce,
    kind,
    address2,
    message,
    expires
  );
  return json({ nonce, message });
}
async function postVerify({ db, account, input }) {
  const challenge = await one(
    db,
    `DELETE FROM hw_challenges WHERE nonce=? RETURNING kind,addr,message,expires`,
    String(input.nonce)
  );
  check(challenge && challenge.expires >= now(), "This request expired. Try again.", 410);
  const { kind, message } = challenge;
  const signed = await verifyWallet({
    kind,
    message,
    address: challenge.addr,
    signature: String(input.signature)
  });
  check(signed, "The signature does not match this wallet.", 401);
  const address2 = kind === "evm" ? challenge.addr.toLowerCase() : challenge.addr;
  const linked = await one(
    db,
    `SELECT w.acct,a.name FROM hw_wallets w JOIN hw_accounts a ON a.id=w.acct WHERE w.addr=?`,
    address2
  );
  if (linked && linked.acct !== account?.id) {
    return json({ token: await openSession(db, linked.acct), name: linked.name, restored: true });
  }
  const owner = account || await createAccount(db);
  await run(
    db,
    `INSERT INTO hw_wallets(addr,kind,acct,at) VALUES(?,?,?,?) ON CONFLICT(addr) DO NOTHING`,
    address2,
    kind,
    owner.id,
    now()
  );
  return json({ token: owner.token || null, name: owner.name, restored: false });
}
async function getWalletBalances({ db, env, url }) {
  const address2 = url.searchParams.get("address") || "";
  check(isEvmAddress(address2), "This wallet address is not valid.");
  const contracts = await contractsByChain(db);
  const open = TESTNET_KEYS.filter((key) => contracts[key]);
  const balances = await Promise.all(
    open.map(
      (key) => rpc(env, key, "eth_getBalance", [address2, "latest"]).then(weiToMicro).catch(() => null)
    )
  );
  return json({ balances: Object.fromEntries(open.map((key, i) => [key, balances[i]])) });
}

// src/worker/api.js
var MAX_BODY = 2e4;
var ROUTES = {
  "GET chains": getChains,
  "GET state": getState,
  "GET quote": quote,
  "POST quote": quote,
  "POST account": postAccount,
  "POST session/end": postSessionEnd,
  "POST offer": postOffer,
  "POST offer/cancel": postOfferCancel,
  "POST ring": postRing,
  "POST ring/lock": postLock,
  "POST ring/cancel": postCancel,
  "POST ring/collect": postCollect,
  "POST ring/sync": postSync,
  "POST wallet/challenge": postChallenge,
  "POST wallet/verify": postVerify,
  "GET wallet/balances": getWalletBalances,
  "POST admin/load": postAdminLoad,
  "POST admin/site": postAdminSite,
  "POST admin/contract": postAdminContract
};
async function readInput(request, url) {
  if (request.method !== "POST") return Object.fromEntries(url.searchParams);
  const body = await request.text();
  check(body.length < MAX_BODY, "Request too large.", 413);
  try {
    const input = JSON.parse(body || "{}");
    if (input && typeof input === "object" && !Array.isArray(input)) return input;
  } catch {
  }
  throw new HttpError("The request body is not valid JSON.");
}
function findRoute(method, path) {
  const ring = method === "GET" && path.match(/^ring\/([0-9a-f]{8,64})$/);
  if (ring) return { handler: getRing, id: ring[1] };
  const name = `${method} ${path}`;
  return Object.hasOwn(ROUTES, name) ? { handler: ROUTES[name] } : null;
}
async function answer(request, env, url) {
  const route = findRoute(request.method, url.pathname.slice("/api/".length));
  check(route, "No such endpoint.", 404);
  const db = env.DB;
  await prepareDatabase(db);
  const input = await readInput(request, url);
  return route.handler({
    db,
    env,
    request,
    url,
    input,
    id: route.id,
    net: input.net === "testnet" ? "testnet" : "practice",
    account: await identify(db, request)
  });
}
async function handleApi(request, env, url) {
  if (!env.DB) {
    const error = "The database is not connected. Add a D1 binding named DB in the Worker settings.";
    return json({ error, setup: true }, 503);
  }
  try {
    return await answer(request, env, url);
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.message }, error.status);
    console.error(error?.stack || error);
    return json({ error: "Something failed on our side. Try again." }, 500);
  }
}

// src/worker/icons.js
var PACK = "https://cdn.jsdelivr.net/npm/@web3icons/core@4.1.1/dist/svgs/networks/background";
var HEADERS = {
  "content-type": "image/svg+xml; charset=utf-8",
  "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
  "x-content-type-options": "nosniff"
};
var fallback = ({ coin, color }) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" fill="${color}"/><text x="12" y="15" font-family="system-ui,sans-serif" font-weight="700" font-size="7.5" text-anchor="middle" fill="#fff">${coin}</text></svg>`;
async function serveIcon(key, ctx) {
  const chain = CHAINS[key];
  const cache2 = globalThis.caches?.default;
  const cacheKey = new Request(`https://splyce.icons/v2/${key}`);
  const hit = await cache2?.match(cacheKey).catch(() => null);
  if (hit) return hit;
  try {
    const response = await fetch(`${PACK}/${chain.icon}.svg.js`, { signal: AbortSignal.timeout(4e3) });
    const [svg] = response.ok ? (await response.text()).match(/<svg[\s\S]*<\/svg>/) || [] : [];
    if (!svg) throw new Error("No icon.");
    const icon = new Response(svg, { headers: { ...HEADERS, "cache-control": "public, max-age=2592000" } });
    if (cache2) ctx.waitUntil(cache2.put(cacheKey, icon.clone()).catch(() => {
    }));
    return icon;
  } catch {
    return new Response(fallback(chain), { headers: { ...HEADERS, "cache-control": "no-store" } });
  }
}

// src/shared/seal.js
function seal(hash) {
  const cells = [];
  for (let bit = 0; bit < 256; bit++) {
    const nibble = parseInt(hash[bit >> 2], 16);
    const on = nibble >> 3 - bit % 4 & 1;
    const x = bit % 16 * 10;
    const y = Math.floor(bit / 16) * 10;
    cells.push(
      on ? `<path d="M${x + 0.8} ${y + 0.8}h8.4v8.4h-8.4z"/>` : `<path d="M${x + 4} ${y + 4}h2v2h-2z" opacity=".45"/>`
    );
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160" fill="currentColor">${cells.join("")}</svg>`;
}

// src/worker/receipt.js
var WIDTH = 960;
var MARGIN = 56;
var RIGHT = WIDTH - MARGIN;
var TABLE_TOP = 268;
var ROW = 48;
var escapeXml = (value) => String(value).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
var text3 = (x, y, value, attributes = "") => `<text x="${x}" y="${y}" ${attributes}>${escapeXml(value)}</text>`;
var rule = (y) => `<path d="M${MARGIN} ${y}H${RIGHT}" stroke="#060607" stroke-opacity=".14"/>`;
var QUIET = 'fill="#555A66" font-size="14"';
var STRONG = 'font-weight="600"';
function header(ring) {
  const practice = ring.net === "practice";
  const facts = [
    ["Swap", ring.id.slice(0, 12)],
    ["Value", "$" + ring.usd.toLocaleString("en-US", { maximumFractionDigits: 2 })],
    ["Started", new Date(ring.t0 * 1e3).toISOString().slice(0, 16).replace("T", " ") + " UTC"],
    ["Settled in", `${ring.done - ring.t0} s`]
  ];
  return [
    `<g transform="translate(${MARGIN} 50) scale(.5)">${mark_default.replace(/<\/?svg[^>]*>/g, "")}</g>`,
    text3(98, 75, "Settlement receipt", 'font-size="24" font-weight="600"'),
    text3(
      RIGHT,
      75,
      practice ? "Settled, practice network" : "Settled, testnet",
      `font-size="15" text-anchor="end" fill="#1D4FE0" ${STRONG}`
    ),
    rule(108),
    ...facts.flatMap(([name, value], i) => [
      text3(MARGIN + i * 220, 144, name, QUIET),
      text3(MARGIN + i * 220, 168, value, STRONG)
    ])
  ];
}
function payments(ring) {
  const columns = [MARGIN, 300, 520, RIGHT];
  const titles = ["Payment", "From", "To", "Network"];
  return [
    ...titles.map((title, i) => text3(columns[i], 234, title, QUIET + (i > 2 ? ' text-anchor="end"' : ""))),
    ...ring.legs.flatMap((leg, i) => {
      const y = TABLE_TOP + i * ROW;
      const { coin, name } = CHAINS[leg.chain];
      return [
        rule(y - 18),
        text3(columns[0], y + 13, `${Number((leg.amt / MICRO).toFixed(6))} ${coin}`, STRONG),
        text3(columns[1], y + 13, leg.name),
        text3(columns[2], y + 13, leg.to),
        text3(columns[3], y + 13, name, 'text-anchor="end"')
      ];
    })
  ];
}
function proof(ring, top) {
  const halves = (x, value) => value.match(/.{32}/g).map((half, i) => text3(x, top + 48 + i * 20, half, 'font-size="15"'));
  const worthless = ring.net === "practice" ? "Practice balances have no value." : "Testnet coins have no value.";
  return [
    rule(top - 18),
    text3(MARGIN, top + 24, "Hash shared by every lock", QUIET),
    ...halves(MARGIN, ring.hash),
    text3(400, top + 24, "Secret that opened them", QUIET),
    ...halves(400, ring.secret),
    text3(MARGIN, top + 116, "SHA-256 of the secret equals the hash. The pattern shows its 256 bits.", QUIET),
    text3(MARGIN, top + 140, worthless, QUIET),
    `<g transform="translate(744 ${top + 8})" color="#060607">${seal(ring.hash).replace("<svg ", '<svg width="160" height="160" ')}</g>`
  ];
}
function drawReceipt(ring) {
  const tableEnd = TABLE_TOP + ring.legs.length * ROW;
  const height = tableEnd + 236;
  const content = [
    `<rect width="${WIDTH}" height="${height}" fill="#fff"/>`,
    ...header(ring),
    ...payments(ring),
    ...proof(ring, tableEnd)
  ];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${height}" width="${WIDTH}" height="${height}" font-family="Geist,'Helvetica Neue',Arial,sans-serif" font-size="16" fill="#060607">${content.join("")}</svg>`;
}
async function serveReceipt(env, id) {
  try {
    await prepareDatabase(env.DB);
    const ring = viewRing(await advance(env.DB, await loadRing(env.DB, id)), null);
    check(ring.state === "done", "This swap has not settled, so it has no receipt.", 409);
    return new Response(drawReceipt(ring), {
      headers: {
        "content-type": "image/svg+xml; charset=utf-8",
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
        "x-content-type-options": "nosniff",
        "cache-control": "public, max-age=300"
      }
    });
  } catch (error) {
    if (!(error instanceof HttpError)) console.error(error?.stack || error);
    const known = error instanceof HttpError;
    return new Response(known ? error.message : "No receipt here.", { status: known ? error.status : 500 });
  }
}

// src/worker/index.js
var page = ({ html, csp }) => new Response(html, {
  headers: {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-cache",
    "content-security-policy": csp,
    "x-frame-options": "DENY",
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
    "permissions-policy": "camera=(), microphone=(), geolocation=()"
  }
});
var file = (body, type) => new Response(body, {
  headers: {
    "content-type": `${type}; charset=utf-8`,
    "cache-control": "public, max-age=3600",
    "x-content-type-options": "nosniff"
  }
});
var FILES = {
  "/logo.svg": [logo_default, "image/svg+xml"],
  "/favicon.svg": [logo_default, "image/svg+xml"],
  "/favicon.ico": [logo_default, "image/svg+xml"],
  "/mark.svg": [mark_default, "image/svg+xml"],
  "/mark-dark.svg": [mark_dark_default, "image/svg+xml"],
  "/SplyceLock.sol": [SplyceLock_default, "text/plain"]
};
var APP_PAGE = { ...page_client_default, html: page_client_default.html.replace('data-view="home"', 'data-view="app"') };
var index_default = {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const { pathname } = url;
    if (pathname.startsWith("/api/")) {
      return request.method === "OPTIONS" ? json({}) : handleApi(request, env, url);
    }
    if (Object.hasOwn(FILES, pathname)) return file(...FILES[pathname]);
    const icon = pathname.match(/^\/i\/(\w+)\.svg$/)?.[1];
    if (icon && Object.hasOwn(CHAINS, icon)) return serveIcon(icon, ctx);
    const receipt = pathname.match(/^\/receipt\/([0-9a-f]{8,64})\.svg$/)?.[1];
    if (receipt && env.DB) return serveReceipt(env, receipt);
    if (pathname === "/admin") return page(page_admin_default);
    if (pathname === "/app") return page(APP_PAGE);
    if (pathname === "/") return page(page_client_default);
    return Response.redirect(`${url.origin}/`, 302);
  }
};
export {
  index_default as default
};
