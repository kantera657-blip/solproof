/* SolProof — built by Gwinnypig. Live public data only. */
(function () {
  "use strict";

  // Plug in the official $SPROOF mint here the moment it launches. Empty = nothing shown.
  const OFFICIAL_SPROOF_MINT = "";

  const DEX = "https://api.dexscreener.com";
  const RUG = "https://api.rugcheck.xyz/v1";
  const RPC_PUBLICNODE = "https://solana-rpc.publicnode.com";
  const RPC_TATUM = "https://solana-mainnet.gateway.tatum.io";
  const WSOL = "So11111111111111111111111111111111111111112";
  const PUMP_INITIAL_SUPPLY = 1000000000;
  const DUST_USD = 100;
  const WATCH_KEY = "solproof.watchlist.v1";

  // Real, live Solana tokens for quick testing (labels are refreshed from DexScreener when tapped).
  const QUICK = [
    { mint: "GBrutL3SuQDybAhd8qgJjw3csKuYnkUh81hmENVcpump", label: "SOLG", sub: "Solana Genesis" },
    { mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", label: "BONK", sub: "" },
    { mint: "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm", label: "WIF", sub: "" },
    { mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", label: "JUP", sub: "" }
  ];

  const $ = (id) => document.getElementById(id);
  const state = {
    mint: null, pairs: [], rug: null, rugErr: null, mintInfo: null, mintInfoErr: null,
    loadId: 0, hideDust: true, sortKey: "liq", sortDir: -1,
    dev: { wallet: null, source: "", sigs: [], decoded: new Map(), next: 0, loading: false, err: null, fetchedAt: null, filter: "all", historyDone: false }
  };

  /* ---------- helpers ---------- */
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const short = (a, n = 4) => (a ? a.slice(0, n) + "…" + a.slice(-n) : "");
  const isAddr = (s) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s || "");
  const num = (v) => (v === null || v === undefined || v === "" || isNaN(Number(v)) ? null : Number(v));

  function fmtUsd(v, opts) {
    v = num(v);
    if (v === null) return "—";
    const a = Math.abs(v);
    if (opts && opts.price) {
      if (a === 0) return "$0";
      if (a >= 1) return "$" + v.toLocaleString("en-US", { maximumFractionDigits: 4 });
      if (a >= 0.0001) return "$" + v.toFixed(6).replace(/0+$/, "");
      return "$" + v.toExponential(3);
    }
    if (a >= 1e9) return "$" + (v / 1e9).toFixed(2) + "B";
    if (a >= 1e6) return "$" + (v / 1e6).toFixed(2) + "M";
    if (a >= 1e3) return "$" + (v / 1e3).toFixed(1) + "K";
    return "$" + v.toLocaleString("en-US", { maximumFractionDigits: 2 });
  }
  function fmtNum(v, d) {
    v = num(v);
    if (v === null) return "—";
    const a = Math.abs(v);
    if (a >= 1e9) return (v / 1e9).toFixed(2) + "B";
    if (a >= 1e6) return (v / 1e6).toFixed(2) + "M";
    if (a >= 1e4) return (v / 1e3).toFixed(1) + "K";
    return v.toLocaleString("en-US", { maximumFractionDigits: d == null ? 2 : d });
  }
  const fmtFull = (v, d) => (num(v) === null ? "—" : Number(v).toLocaleString("en-US", { maximumFractionDigits: d == null ? 2 : d }));
  function fmtPct(v) {
    v = num(v);
    if (v === null) return "—";
    return (v > 0 ? "+" : "") + v.toLocaleString("en-US", { maximumFractionDigits: 2 }) + "%";
  }
  const pctClass = (v) => (num(v) === null ? "" : Number(v) >= 0 ? "up" : "down");
  function fmtTime(ms) {
    if (!ms) return "—";
    return new Date(ms).toLocaleString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) + " ET";
  }
  function ago(ms) {
    if (!ms) return "";
    const s = Math.max(0, (Date.now() - ms) / 1000);
    if (s < 60) return Math.floor(s) + "s ago";
    if (s < 3600) return Math.floor(s / 60) + "m ago";
    if (s < 86400) return Math.floor(s / 3600) + "h ago";
    return Math.floor(s / 86400) + "d ago";
  }
  let toastT;
  function toast(msg) {
    const t = $("toast");
    t.textContent = msg;
    t.classList.remove("hidden");
    clearTimeout(toastT);
    toastT = setTimeout(() => t.classList.add("hidden"), 2200);
  }
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; }
    catch (e) {
      try {
        const ta = document.createElement("textarea");
        ta.value = text; ta.style.position = "fixed"; ta.style.opacity = "0";
        document.body.appendChild(ta); ta.select();
        const ok = document.execCommand("copy"); document.body.removeChild(ta); return ok;
      } catch (e2) { return false; }
    }
  }
  async function fetchJson(url, opts, timeoutMs) {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), timeoutMs || 15000);
    try {
      const res = await fetch(url, Object.assign({ signal: ctl.signal }, opts || {}));
      if (res.status === 429) { const e = new Error("Rate limited (HTTP 429)"); e.status = 429; throw e; }
      if (!res.ok) { const e = new Error("HTTP " + res.status); e.status = res.status; throw e; }
      return await res.json();
    } finally { clearTimeout(t); }
  }
  async function rpc(url, method, params) {
    const body = await fetchJson(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) }, 20000);
    if (body.error) { const e = new Error(body.error.message || "RPC error"); e.code = body.error.code; throw e; }
    return body.result;
  }
  const solscanTx = (s) => "https://solscan.io/tx/" + s;
  const solscanAcct = (a) => "https://solscan.io/account/" + a;
  const solscanToken = (m) => "https://solscan.io/token/" + m;

  /* ---------- quick chips + watchlist ---------- */
  function renderQuick() {
    const box = $("quickChips");
    box.innerHTML = '<span class="lbl">Try live:</span>' + QUICK.map((q) =>
      '<button class="chip' + (state.mint === q.mint ? " active" : "") + '" data-mint="' + q.mint + '">$' + esc(q.label) + (q.sub ? " <small>" + esc(q.sub) + "</small>" : "") + "</button>").join("");
  }
  function getWatch() {
    try { const v = JSON.parse(localStorage.getItem(WATCH_KEY) || "[]"); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }
  function setWatch(list) { try { localStorage.setItem(WATCH_KEY, JSON.stringify(list.slice(0, 30))); } catch (e) {} }
  function renderWatch() {
    const list = getWatch();
    const box = $("watchChips");
    if (!list.length) { box.classList.add("hidden"); box.innerHTML = ""; return; }
    box.classList.remove("hidden");
    box.innerHTML = '<span class="lbl">★ Watchlist:</span>' + list.map((w) =>
      '<span class="chip' + (state.mint === w.mint ? " active" : "") + '"><button class="x" style="color:inherit;font-weight:700" data-mint="' + esc(w.mint) + '">' + esc(w.symbol ? "$" + w.symbol : short(w.mint)) + '</button><button class="x" data-unwatch="' + esc(w.mint) + '" aria-label="Remove from watchlist">✕</button></span>').join("");
  }
  function toggleWatch() {
    if (!state.mint) return;
    const list = getWatch();
    const i = list.findIndex((w) => w.mint === state.mint);
    if (i >= 0) { list.splice(i, 1); toast("Removed from watchlist"); }
    else { list.unshift({ mint: state.mint, symbol: tokenSymbol() }); toast("Saved to watchlist"); }
    setWatch(list); renderWatch(); renderOverview();
  }
  function isWatched() { return getWatch().some((w) => w.mint === state.mint); }

  /* ---------- token helpers ---------- */
  function mainPairs() { return state.pairs.filter((p) => p.baseToken && p.baseToken.address === state.mint); }
  function childPairs() { return state.pairs.filter((p) => p.quoteToken && p.quoteToken.address === state.mint && p.baseToken.address !== state.mint); }
  function primaryPair() {
    const mp = mainPairs().slice().sort((a, b) => ((b.liquidity && b.liquidity.usd) || 0) - ((a.liquidity && a.liquidity.usd) || 0));
    return mp[0] || state.pairs.find((p) => p.baseToken && p.baseToken.address === state.mint) || null;
  }
  function tokenSymbol() {
    const p = primaryPair();
    if (p) return p.baseToken.symbol;
    if (state.rug && state.rug.tokenMeta && state.rug.tokenMeta.symbol) return state.rug.tokenMeta.symbol;
    return "";
  }
  function tokenName() {
    const p = primaryPair();
    if (p) return p.baseToken.name;
    if (state.rug && state.rug.tokenMeta && state.rug.tokenMeta.name) return state.rug.tokenMeta.name;
    return "";
  }
  function isPumpFun() {
    if (state.rug && state.rug.launchpad && /pump/i.test(state.rug.launchpad.platform || state.rug.launchpad.name || "")) return true;
    return /pump$/.test(state.mint || "");
  }
  function stageInfo() {
    const mp = mainPairs();
    const dexes = Array.from(new Set(mp.filter((p) => p.dexId !== "pumpfun").map((p) => p.dexId)));
    const onCurve = mp.some((p) => p.dexId === "pumpfun");
    if (dexes.length) return { label: "Graduated · " + dexes.map(dexName).join(", "), cls: "g" };
    if (onCurve) return { label: "pump.fun bonding curve", cls: "a" };
    return null;
  }
  function dexName(d) {
    return ({ pumpswap: "PumpSwap", pumpfun: "pump.fun", raydium: "Raydium", meteora: "Meteora", orca: "Orca", meteoradbc: "Meteora DBC" })[d] || d;
  }

  /* ---------- load ---------- */
  function setStatus(html) { $("status").innerHTML = html || ""; }

  async function loadMint(mint, pushUrl) {
    mint = (mint || "").trim();
    if (!isAddr(mint)) { setStatus('<div class="note bad">That doesn\'t look like a Solana address. Paste a mint address, or type a name/ticker to search.</div>'); return; }
    const id = ++state.loadId;
    state.mint = mint;
    state.pairs = []; state.rug = null; state.rugErr = null; state.mintInfo = null; state.mintInfoErr = null;
    state.dev = { wallet: null, source: "", sigs: [], decoded: new Map(), next: 0, loading: false, err: null, fetchedAt: null, filter: "all", historyDone: false };
    $("searchResults").innerHTML = "";
    $("intro").classList.add("hidden");
    $("result").classList.remove("hidden");
    ["overview", "supply", "safety", "devproof", "ecosystem"].forEach((k) => { $(k).innerHTML = '<div class="skel" style="width:40%"></div><div class="skel"></div><div class="skel" style="width:80%"></div>'; });
    setStatus('<div class="note"><span class="spin"></span> Loading live data for <span class="mono">' + esc(short(mint, 6)) + "</span>…</div>");
    renderQuick(); renderWatch();
    if (pushUrl !== false) {
      const u = new URL(location.href); u.searchParams.set("mint", mint); u.searchParams.delete("q");
      history.replaceState(null, "", u.toString());
    }

    const dexP = fetchJson(DEX + "/latest/dex/tokens/" + mint).then((d) => (d && d.pairs) || []).catch((e) => ({ err: e }));
    const rugP = fetchJson(RUG + "/tokens/" + mint + "/report", null, 25000).catch((e) => ({ err: e }));
    const mintP = rpc(RPC_PUBLICNODE, "getAccountInfo", [mint, { encoding: "jsonParsed" }]).catch(async (e1) => {
      try { return await rpc(RPC_TATUM, "getAccountInfo", [mint, { encoding: "jsonParsed" }]); } catch (e2) { return { err: e1 }; }
    });

    const [dex, rug, mi] = await Promise.all([dexP, rugP, mintP]);
    if (id !== state.loadId) return;

    if (dex && dex.err) { state.pairs = []; state.dexErr = dex.err.message; } else { state.pairs = (dex || []).filter((p) => p.chainId === "solana"); state.dexErr = null; }
    if (rug && rug.err) { state.rug = null; state.rugErr = rug.err.message; } else { state.rug = rug; }
    if (mi && mi.err) { state.mintInfo = null; state.mintInfoErr = mi.err.message; }
    else if (mi && mi.value && mi.value.data && mi.value.data.parsed && mi.value.data.parsed.type === "mint") {
      const info = mi.value.data.parsed.info;
      state.mintInfo = { supply: info.supply, decimals: info.decimals, mintAuthority: info.mintAuthority || null, freezeAuthority: info.freezeAuthority || null, program: mi.value.owner };
    } else { state.mintInfo = null; state.mintInfoErr = "Address is not a token mint on Solana"; }

    const found = state.pairs.length || state.mintInfo || (state.rug && state.rug.token);
    if (!found) {
      setStatus('<div class="note bad">No Solana token found for <span class="mono">' + esc(mint) + "</span>. Check the address and try again.</div>");
      $("result").classList.add("hidden");
      return;
    }
    setStatus("");
    renderOverview(); renderSupply(); renderSafety(); renderEcosystem(); renderWatch();
    document.title = (tokenSymbol() ? "$" + tokenSymbol() + " · " : "") + "SolProof";

    // Dev proof: auto-load the creator wallet reported by RugCheck.
    const creator = state.rug && state.rug.creator;
    if (creator && isAddr(creator)) startDev(creator, "Creator wallet reported by RugCheck", true);
    else { state.dev.source = ""; renderDevProof(); }
  }

  async function search(q) {
    setStatus('<div class="note"><span class="spin"></span> Searching DexScreener for "' + esc(q) + '"…</div>');
    try {
      const d = await fetchJson(DEX + "/latest/dex/search?q=" + encodeURIComponent(q));
      const pairs = ((d && d.pairs) || []).filter((p) => p.chainId === "solana");
      const seen = new Map();
      pairs.forEach((p) => {
        const a = p.baseToken.address;
        const liq = (p.liquidity && p.liquidity.usd) || 0;
        if (!seen.has(a) || ((seen.get(a).liquidity && seen.get(a).liquidity.usd) || 0) < liq) seen.set(a, p);
      });
      const list = Array.from(seen.values()).sort((a, b) => ((b.liquidity && b.liquidity.usd) || 0) - ((a.liquidity && a.liquidity.usd) || 0)).slice(0, 12);
      setStatus("");
      if (!list.length) { $("searchResults").innerHTML = '<div class="note warn">No Solana tokens found on DexScreener for "' + esc(q) + '".</div>'; return; }
      $("searchResults").innerHTML = '<div class="card" style="margin-top:12px"><h2>Search results <span class="src">DexScreener · live</span></h2><div class="plist" style="margin-top:8px">' +
        list.map((p) => '<button class="pcard" style="text-align:left;width:100%;color:inherit" data-mint="' + esc(p.baseToken.address) + '"><div class="h"><div class="nm">' + esc(p.baseToken.name) + ' <small>$' + esc(p.baseToken.symbol) + '</small></div><span class="badge c">' + esc(dexName(p.dexId)) + '</span></div><div class="m"><div><span>MC</span><b>' + fmtUsd(p.marketCap) + '</b></div><div><span>Liq</span><b>' + fmtUsd(p.liquidity && p.liquidity.usd) + '</b></div><div><span>24h Vol</span><b>' + fmtUsd(p.volume && p.volume.h24) + '</b></div><div><span>Mint</span><b class="mono">' + esc(short(p.baseToken.address)) + "</b></div></div></button>").join("") + "</div></div>";
    } catch (e) {
      setStatus('<div class="note bad">Search failed: ' + esc(e.message) + "</div>");
    }
  }

  /* ---------- overview ---------- */
  function renderOverview() {
    const el = $("overview");
    const p = primaryPair();
    const sym = tokenSymbol(), name = tokenName();
    const info = (p && p.info) || {};
    const img = info.imageUrl ? '<img class="logo" src="' + esc(info.imageUrl) + '" alt="" loading="lazy">' : '<div class="ph">' + esc((sym || "?").slice(0, 2)) + "</div>";
    const stage = stageInfo();
    const mp = mainPairs();
    const liqTotal = mp.reduce((s, x) => s + ((x.liquidity && x.liquidity.usd) || 0), 0);
    const volTotal = mp.reduce((s, x) => s + ((x.volume && x.volume.h24) || 0), 0);
    const buys = mp.reduce((s, x) => s + ((x.txns && x.txns.h24 && x.txns.h24.buys) || 0), 0);
    const sells = mp.reduce((s, x) => s + ((x.txns && x.txns.h24 && x.txns.h24.sells) || 0), 0);
    const links = [];
    if (p) links.push('<a class="btn small" href="' + esc(p.url) + '" target="_blank" rel="noopener">DexScreener ↗</a>');
    links.push('<a class="btn small" href="' + solscanToken(state.mint) + '" target="_blank" rel="noopener">Solscan ↗</a>');
    (info.websites || []).slice(0, 2).forEach((w) => links.push('<a class="btn small" href="' + esc(w.url) + '" target="_blank" rel="noopener">Website ↗</a>'));
    (info.socials || []).filter((s) => s.type === "twitter").slice(0, 1).forEach((s) => links.push('<a class="btn small" href="' + esc(s.url) + '" target="_blank" rel="noopener">X ↗</a>'));

    const pc = (p && p.priceChange) || {};
    const chg = ["m5", "h1", "h6", "h24"].map((k) => '<div><span class="k">' + k.replace("m", "m").toUpperCase() + '</span><span class="v ' + pctClass(pc[k]) + '">' + fmtPct(pc[k]) + "</span></div>").join("");

    el.innerHTML =
      '<div class="thead">' + img + '<div style="min-width:0;flex:1"><div class="tname">' + esc(name || "Unknown token") + (sym ? " <small>$" + esc(sym) + "</small>" : "") + "</div>" +
      '<div class="mintline"><code>' + esc(short(state.mint, 6)) + '</code><button class="btn small" data-copy="' + esc(state.mint) + '">Copy mint</button></div>' +
      '<div class="badges">' + (stage ? '<span class="badge ' + stage.cls + '">' + esc(stage.label) + "</span>" : "") +
      (state.rug && state.rug.launchpad && state.rug.launchpad.name ? '<span class="badge v">Launchpad: ' + esc(state.rug.launchpad.name) + "</span>" : "") +
      (mp.length ? '<span class="badge">' + mp.length + " market" + (mp.length === 1 ? "" : "s") + "</span>" : "") +
      (childPairs().length ? '<span class="badge c">' + childPairs().length + " coin" + (childPairs().length === 1 ? "" : "s") + " paired against it</span>" : "") +
      "</div></div></div>" +
      (p ? '<div class="stats">' +
        '<div class="stat"><div class="k">Price</div><div class="v">' + fmtUsd(p.priceUsd, { price: true }) + '</div><div class="s">' + (p.priceNative ? esc(fmtNum(p.priceNative, 9)) + " " + esc(p.quoteToken.symbol) : "") + "</div></div>" +
        '<div class="stat"><div class="k">Market Cap</div><div class="v">' + fmtUsd(p.marketCap != null ? p.marketCap : p.fdv) + '</div><div class="s">' + (p.marketCap == null && p.fdv != null ? "FDV" : "Top pool: " + esc(dexName(p.dexId))) + "</div></div>" +
        '<div class="stat"><div class="k">Liquidity</div><div class="v">' + fmtUsd(liqTotal) + '</div><div class="s">Across ' + mp.length + " market" + (mp.length === 1 ? "" : "s") + "</div></div>" +
        '<div class="stat"><div class="k">24h Volume</div><div class="v">' + fmtUsd(volTotal) + '</div><div class="s">All markets</div></div>' +
        '<div class="stat"><div class="k">24h Buys</div><div class="v up">' + fmtFull(buys, 0) + '</div><div class="s">txns</div></div>' +
        '<div class="stat"><div class="k">24h Sells</div><div class="v down">' + fmtFull(sells, 0) + '</div><div class="s">txns</div></div>' +
        '<div class="stat"><div class="k">Holders</div><div class="v">' + (state.rug && state.rug.totalHolders != null ? fmtFull(state.rug.totalHolders, 0) : "—") + '</div><div class="s">RugCheck</div></div>' +
        '<div class="stat"><div class="k">Pair created</div><div class="v" style="font-size:13.5px">' + (p.pairCreatedAt ? esc(fmtTime(p.pairCreatedAt)) + '</div><div class="s">' + esc(ago(p.pairCreatedAt)) : "—") + "</div></div>" +
        '</div><div class="chg">' + chg + "</div>"
        : '<div class="note warn" style="margin-top:10px">DexScreener has no market listed for this mint' + (state.dexErr ? " (" + esc(state.dexErr) + ")" : "") + ". On-chain data below still comes straight from Solana.</div>") +
      '<div class="actions"><button class="btn small" id="shareBtn">🔗 Share link</button><button class="btn small' + (isWatched() ? " on" : "") + '" id="watchBtn">' + (isWatched() ? "★ In watchlist" : "☆ Add to watchlist") + '</button><button class="btn small" id="refreshBtn">↻ Refresh</button>' + links.join("") + "</div>" +
      '<div class="sub" style="margin:8px 0 0">Live snapshot loaded ' + esc(fmtTime(Date.now())) + " · DexScreener</div>";
  }

  /* ---------- supply & burn ---------- */
  function renderSupply() {
    const el = $("supply");
    let html = '<h2>Supply &amp; Burn <span class="src">Solana RPC · live</span></h2>';
    const mi = state.mintInfo;
    if (!mi) {
      html += '<div class="note warn">Could not read the mint account from public RPC' + (state.mintInfoErr ? " (" + esc(state.mintInfoErr) + ")" : "") + ". ";
      if (state.rug && state.rug.token) {
        const s = Number(state.rug.token.supply) / Math.pow(10, state.rug.token.decimals || 0);
        html += "RugCheck reports current supply of <b>" + fmtFull(s) + "</b>.";
      }
      html += ' <a href="' + solscanToken(state.mint) + '" target="_blank" rel="noopener">View on Solscan ↗</a></div>';
      el.innerHTML = html; return;
    }
    const supply = Number(mi.supply) / Math.pow(10, mi.decimals || 0);
    const pump = isPumpFun();
    html += '<div class="rows" style="margin-top:10px">';
    html += '<div class="row"><span class="k">Current on-chain supply</span><span class="v mono">' + fmtFull(supply, 6) + "</span></div>";
    if (pump) {
      const burned = PUMP_INITIAL_SUPPLY - supply;
      if (burned > 0.000001) {
        html += '<div class="row"><span class="k">pump.fun starting supply</span><span class="v mono">' + fmtFull(PUMP_INITIAL_SUPPLY, 0) + "</span></div>";
        html += '<div class="row"><span class="k">Burned / removed since launch</span><span class="v mono up">' + fmtFull(burned, 6) + " (" + (burned / PUMP_INITIAL_SUPPLY * 100).toFixed(2) + "%)</span></div>";
      } else {
        html += '<div class="row"><span class="k">Burned since launch</span><span class="v">None detected (supply is at the 1B start)</span></div>';
      }
    }
    html += '<div class="row"><span class="k">Decimals</span><span class="v mono">' + esc(mi.decimals) + "</span></div>";
    html += '<div class="row"><span class="k">Token program</span><span class="v">' + (mi.program === "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb" ? "Token-2022" : "SPL Token") + "</span></div>";
    html += "</div>";
    if (pump) html += '<div class="note">Burned = pump.fun\'s fixed 1,000,000,000 starting supply minus the current supply read from the mint account on Solana. Who burned what is shown in Dev Proof below.</div>';
    else html += '<div class="note">This is not a pump.fun token, so there is no standard starting supply to compare against. Only the live on-chain supply is shown.</div>';
    html += '<div class="actions"><a class="btn small" href="' + solscanToken(state.mint) + '" target="_blank" rel="noopener">Supply on Solscan ↗</a></div>';
    el.innerHTML = html;
  }

  /* ---------- safety ---------- */
  function renderSafety() {
    const el = $("safety");
    let html = '<h2>Safety &amp; Rug Check <span class="src">RugCheck + Solana RPC</span></h2>';
    const r = state.rug;
    const mi = state.mintInfo;
    const mintAuth = mi ? mi.mintAuthority : (r && r.token ? r.token.mintAuthority : undefined);
    const freezeAuth = mi ? mi.freezeAuthority : (r && r.token ? r.token.freezeAuthority : undefined);

    if (r) {
      const score = num(r.score_normalised);
      const risks = r.risks || [];
      const danger = risks.some((x) => x.level === "danger") || r.rugged;
      const cls = r.rugged || danger ? "bad" : (risks.length || (score !== null && score > 30) ? "mid" : "");
      const label = r.rugged ? "Flagged as rugged" : danger ? "Danger risks found" : risks.length ? risks.length + " warning" + (risks.length === 1 ? "" : "s") : "No risks flagged";
      html += '<div class="score"><div class="ring ' + cls + '">' + (score === null ? "—" : score + '<span style="font-size:9px">/100</span>') + '</div><div><div class="t">' + esc(label) + '</div><div class="d">RugCheck score (lower is safer)</div></div></div>';
    } else {
      html += '<div class="note warn">RugCheck did not respond' + (state.rugErr ? " (" + esc(state.rugErr) + ")" : "") + ". Authority checks below come straight from Solana.</div>";
    }

    html += '<div class="rows">';
    const authRow = (k, v) => '<div class="row"><span class="k">' + k + '</span><span class="v">' + (v === undefined ? "—" : v === null ? '<span class="up">Revoked ✓</span>' : '<span class="down">Active ⚠</span> <a class="mono" href="' + solscanAcct(v) + '" target="_blank" rel="noopener">' + esc(short(v)) + "</a>") + "</span></div>";
    html += authRow("Mint authority (can print more)", mintAuth);
    html += authRow("Freeze authority (can freeze wallets)", freezeAuth);

    if (r) {
      const markets = r.markets || [];
      if (markets.length) {
        const withUsd = markets.map((m) => { const lp = m.lp || {}; return { m, pct: num(lp.lpLockedPct), usd: (num(lp.quoteUSD) || 0) + (num(lp.baseUSD) || 0) }; });
        const totUsd = withUsd.reduce((a, x) => a + x.usd, 0);
        const lockedUsd = withUsd.reduce((a, x) => a + x.usd * ((x.pct || 0) / 100), 0);
        if (totUsd > 0) html += '<div class="row"><span class="k">LP locked / burned (liquidity-weighted)</span><span class="v">' + (lockedUsd / totUsd * 100).toFixed(1) + "% of " + fmtUsd(totUsd) + "</span></div>";
        const groups = {};
        withUsd.forEach((x) => { const k = x.m.marketType || "pool"; groups[k] = groups[k] || { n: 0, locked: 0, usd: 0 }; groups[k].n++; groups[k].usd += x.usd; if ((x.pct || 0) >= 99) groups[k].locked++; });
        const parts = Object.keys(groups).sort((a, b) => groups[b].usd - groups[a].usd).map((k) => esc(k) + ": " + groups[k].locked + "/" + groups[k].n + " pools locked/burned" + (groups[k].usd ? " · " + fmtUsd(groups[k].usd) : ""));
        html += '<div class="row" style="align-items:flex-start"><span class="k">LP lock / burn by pool type</span><span class="v" style="font-weight:600">' + parts.join("<br>") + "</span></div>";
      } else {
        html += '<div class="row"><span class="k">LP lock / burn</span><span class="v">No AMM pools reported</span></div>';
      }
      const th = r.topHolders || [];
      const known = r.knownAccounts || {};
      const kindOf = (h) => { const k = known[h.owner] || known[h.address]; return k ? k.type : null; };
      if (th.length) {
        const top = th[0];
        const wallets = th.filter((h) => { const k = kindOf(h); return k !== "AMM" && k !== "LOCKER"; });
        const top10 = wallets.slice(0, 10).reduce((s, h) => s + (h.pct || 0), 0);
        const poolPct = th.filter((h) => kindOf(h) === "AMM").reduce((s, h) => s + (h.pct || 0), 0);
        const lockPct = th.filter((h) => kindOf(h) === "LOCKER").reduce((s, h) => s + (h.pct || 0), 0);
        html += '<div class="row"><span class="k">Largest holder</span><span class="v">' + top.pct.toFixed(2) + "% " + (kindOf(top) ? '<span class="badge">' + esc((known[top.owner] || known[top.address]).name) + "</span>" : "") + "</span></div>";
        html += '<div class="row"><span class="k">Largest wallet (not pool/locker)</span><span class="v">' + (wallets.length ? wallets[0].pct.toFixed(2) + "%" : "—") + "</span></div>";
        html += '<div class="row"><span class="k">Top 10 wallets combined</span><span class="v ' + (top10 > 30 ? "down" : "") + '">' + top10.toFixed(2) + "%</span></div>";
        if (poolPct) html += '<div class="row"><span class="k">Held by pools (in top 20)</span><span class="v">' + poolPct.toFixed(2) + "%</span></div>";
        if (lockPct) html += '<div class="row"><span class="k">Held by lockers (in top 20)</span><span class="v">' + lockPct.toFixed(2) + "%</span></div>";
      }
      if (r.creator) html += '<div class="row"><span class="k">Creator wallet balance</span><span class="v">' + fmtNum(r.creatorBalance) + " tokens</span></div>";
      if (r.graphInsidersDetected != null) html += '<div class="row"><span class="k">Insider accounts flagged</span><span class="v">' + fmtFull(r.graphInsidersDetected, 0) + "</span></div>";
      if (r.tokenMeta && r.tokenMeta.mutable != null) html += '<div class="row"><span class="k">Metadata</span><span class="v">' + (r.tokenMeta.mutable ? '<span class="down">Mutable</span>' : '<span class="up">Immutable ✓</span>') + "</span></div>";
      html += "</div>";

      const risks = r.risks || [];
      if (risks.length) {
        html += '<div class="sect-title">Risk flags</div><div class="rows">' + risks.map((x) => '<div class="risk ' + esc(x.level || "warn") + '"><span class="dot"></span><div><b>' + esc(x.name) + "</b>" + (x.value ? " · " + esc(x.value) : "") + (x.description ? "<small>" + esc(x.description) + "</small>" : "") + "</div></div>").join("") + "</div>";
      } else {
        html += '<div class="ok-line">✓ RugCheck lists no risk flags for this token.</div>';
      }
    } else {
      html += "</div>";
    }
    html += '<div class="actions"><a class="btn small" href="https://rugcheck.xyz/tokens/' + esc(state.mint) + '" target="_blank" rel="noopener">Full RugCheck ↗</a></div>';
    el.innerHTML = html;
  }

  /* ---------- dev proof ---------- */
  function startDev(wallet, source, allowFollow, note) {
    state.dev = { wallet, source, sigs: [], decoded: new Map(), next: 0, loading: true, err: null, fetchedAt: null, filter: "all", historyDone: false, loadId: state.loadId, allowFollow: !!allowFollow, followNote: note || "" };
    renderDevProof();
    loadDevSigs();
  }

  async function loadDevSigs() {
    const dev = state.dev, id = state.loadId;
    try {
      const sigs = await rpc(RPC_PUBLICNODE, "getSignaturesForAddress", [dev.wallet, { limit: 1000 }]);
      if (id !== state.loadId || dev !== state.dev) return;
      dev.sigs = sigs || [];
      dev.historyDone = dev.sigs.length < 1000;
      dev.fetchedAt = Date.now();
      dev.loading = false;
      renderDevProof();
      decodeMore(25);
    } catch (e) {
      if (id !== state.loadId || dev !== state.dev) return;
      dev.loading = false; dev.err = e.message || "RPC error";
      renderDevProof();
    }
  }

  function classify(tx, sigInfo, wallet) {
    const meta = tx.meta || {};
    const keys = tx.transaction.message.accountKeys || [];
    const signer = keys[0] ? keys[0].pubkey : null;
    const signed = keys.some((k) => k.pubkey === wallet && k.signer);
    const idx = keys.findIndex((k) => k.pubkey === wallet);
    const solDelta = idx >= 0 ? (meta.postBalances[idx] - meta.preBalances[idx]) / 1e9 : 0;
    const bal = (list) => {
      const out = {};
      (list || []).forEach((b) => { if (b.owner === wallet) out[b.mint] = (out[b.mint] || 0) + Number(b.uiTokenAmount.uiAmountString || b.uiTokenAmount.uiAmount || 0); });
      return out;
    };
    const pre = bal(meta.preTokenBalances), post = bal(meta.postTokenBalances);
    const deltas = {};
    new Set(Object.keys(pre).concat(Object.keys(post))).forEach((m) => { const d = (post[m] || 0) - (pre[m] || 0); if (Math.abs(d) > 0) deltas[m] = d; });
    const logs = (meta.logMessages || []).filter((l) => l.indexOf("Instruction:") >= 0).map((l) => l.split("Instruction:")[1].trim());
    const has = (re) => logs.some((l) => re.test(l));
    const tok = deltas[state.mint] || 0;
    const failed = !!(sigInfo.err || meta.err);
    let kind = "other", label = "Other";
    if (failed) { kind = "fail"; label = "Failed"; }
    else if (has(/^Burn/) && Object.values(deltas).some((d) => d < 0)) { kind = "burn"; label = "Burn"; }
    else if (tok > 0) { kind = "buy"; label = signed ? "Buy / receive" : "Received"; }
    else if (tok < 0) { kind = "sell"; label = has(/Sell/) ? "Sell" : "Sent / sold"; }
    else if (has(/^Create/) && signed) { kind = "create"; label = "Create"; }
    else if (has(/DistributeCreatorFees|SweepCreatorFee|CollectCreatorFee|TransferCreatorFees/)) { kind = "fee"; label = "Creator fees"; }
    else if (!signed && Math.abs(solDelta) < 1e-9 && !Object.keys(deltas).length) { kind = "ref"; label = "Referenced"; }
    else if (Math.abs(solDelta) > 0.00001) { kind = "other"; label = solDelta > 0 ? "SOL in" : "SOL out"; }
    const burnedMint = kind === "burn" ? Object.keys(deltas).find((m) => deltas[m] < 0) : null;
    return { kind, label, signed, signer, solDelta, tok, deltas, logs, failed, burnedMint, time: (tx.blockTime || sigInfo.blockTime || 0) * 1000 };
  }

  async function decodeMore(count) {
    const dev = state.dev, id = state.loadId;
    if (dev.decoding) return;
    dev.decoding = true;
    const end = Math.min(dev.sigs.length, dev.next + count);
    const queue = [];
    for (let i = dev.next; i < end; i++) queue.push(i);
    dev.next = end;
    renderDevProof();
    let rateLimited = false;
    const worker = async () => {
      while (queue.length) {
        const i = queue.shift();
        const s = dev.sigs[i];
        let tries = 0, done = false;
        while (!done && tries < 3) {
          tries++;
          try {
            const tx = await rpc(RPC_PUBLICNODE, "getTransaction", [s.signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 1 }]);
            if (id !== state.loadId || dev !== state.dev) return;
            dev.decoded.set(s.signature, tx ? classify(tx, s, dev.wallet) : { kind: "other", label: "Unavailable", missing: true, time: (s.blockTime || 0) * 1000, logs: [], deltas: {}, tok: 0, solDelta: 0 });
            done = true;
          } catch (e) {
            if (/429|rate|too many/i.test(e.message || "")) rateLimited = true;
            await new Promise((r) => setTimeout(r, 700 * tries));
          }
        }
        if (!done && id === state.loadId && dev === state.dev) dev.decoded.set(s.signature, { kind: "other", label: "Not decoded", missing: true, time: (s.blockTime || 0) * 1000, logs: [], deltas: {}, tok: 0, solDelta: 0 });
        if (id === state.loadId && dev === state.dev) renderDevProof();
        await new Promise((r) => setTimeout(r, 120));
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    if (id !== state.loadId || dev !== state.dev) return;
    dev.decoding = false;
    dev.rateLimited = rateLimited;
    // If the RugCheck "creator" wallet never signed anything and never moved this token,
    // follow the wallet that actually signs its transactions (often the real dev wallet).
    if (dev.allowFollow) {
      dev.allowFollow = false;
      const list = Array.from(dev.decoded.values()).filter((d) => !d.missing);
      const selfSigned = list.some((d) => d.signed);
      const moved = list.some((d) => d.tok);
      const signers = {};
      list.forEach((d) => { if (d.signer && d.signer !== dev.wallet) signers[d.signer] = (signers[d.signer] || 0) + 1; });
      const top = Object.keys(signers).sort((a, b) => signers[b] - signers[a])[0];
      if (list.length >= 5 && !selfSigned && !moved && top && signers[top] >= list.length * 0.6 && isAddr(top)) {
        const from = dev.wallet;
        startDev(top, "Dev wallet that signs this token's creator transactions", false,
          "RugCheck lists " + short(from, 6) + " as the creator, but that wallet never signed a transaction and never moved $" + (tokenSymbol() || "this token") + ". The transactions it appears in were signed by " + short(top, 6) + ", so SolProof opened that wallet. Use \"Use RugCheck creator\" to see the listed wallet.");
        return;
      }
    }
    renderDevProof();
  }

  function renderDevProof() {
    const el = $("devproof");
    const dev = state.dev;
    const sym = tokenSymbol() || "token";
    let html = '<h2>Honest On-Chain Dev Proof <span class="src">Solana RPC · live</span></h2>' +
      '<p class="sub">Every recent transaction touching the wallet, classified from the actual on-chain balance changes — buys, sells <b>and</b> burns. Nothing is cherry-picked.</p>';
    if (dev.followNote) html += '<div class="note">' + esc(dev.followNote) + "</div>";
    html += '<div class="walletbox"><input id="devInput" type="text" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Paste any dev / team wallet address" value="' + esc(dev.wallet || "") + '"><button class="btn" id="devGo">Inspect</button></div>';
    if (state.rug && state.rug.creator && state.rug.creator !== dev.wallet) html += '<div class="chips"><button class="chip" data-dev="' + esc(state.rug.creator) + '">Use RugCheck creator <small class="mono">' + esc(short(state.rug.creator)) + "</small></button></div>";

    if (!dev.wallet) {
      html += '<div class="note">No creator wallet was reported for this token. Paste a dev wallet above to inspect its on-chain activity.</div>';
      el.innerHTML = html; return;
    }
    html += '<div class="mintline"><span class="sub" style="margin:0">' + esc(dev.source || "Wallet") + ':</span> <a class="mono" href="' + solscanAcct(dev.wallet) + '" target="_blank" rel="noopener">' + esc(short(dev.wallet, 6)) + '</a><button class="btn small" data-copy="' + esc(dev.wallet) + '">Copy</button></div>';

    if (dev.loading) { html += '<div class="note"><span class="spin"></span> Reading recent transactions from Solana…</div>'; el.innerHTML = html; return; }
    if (dev.err) {
      html += '<div class="note warn">Public Solana RPC could not return this wallet\'s transactions right now (' + esc(dev.err) + '). You can still view every transaction directly on <a href="' + solscanAcct(dev.wallet) + '" target="_blank" rel="noopener">Solscan ↗</a>.</div>';
      el.innerHTML = html; return;
    }
    if (!dev.sigs.length) {
      html += '<div class="note">No transactions found for this wallet on Solana. <a href="' + solscanAcct(dev.wallet) + '" target="_blank" rel="noopener">Check on Solscan ↗</a></div>';
      el.innerHTML = html; return;
    }

    const decodedList = dev.sigs.map((s) => dev.decoded.get(s.signature)).filter(Boolean);
    const done = decodedList.length;
    const target = dev.next;
    let bought = 0, sold = 0, burned = 0, burnedOther = {}, buys = 0, sells = 0, burns = 0, fees = 0, refs = 0, created = 0;
    const signers = {};
    decodedList.forEach((d) => {
      if (d.missing) return;
      if (!d.failed) {
        if (d.tok > 0) { bought += d.tok; buys++; }
        if (d.tok < 0 && d.kind !== "burn") { sold += -d.tok; sells++; }
        if (d.kind === "burn" && d.burnedMint) {
          burns++;
          if (d.burnedMint === state.mint) burned += -(d.deltas[d.burnedMint] || 0); else burnedOther[d.burnedMint] = (burnedOther[d.burnedMint] || 0) + -(d.deltas[d.burnedMint] || 0);
        }
      }
      if (d.kind === "fee") fees++;
      if (d.kind === "ref") refs++;
      if (d.kind === "create") created++;
      if (d.signer && d.signer !== dev.wallet) signers[d.signer] = (signers[d.signer] || 0) + 1;
    });
    const oldest = dev.sigs[Math.min(target, dev.sigs.length) - 1];
    const scope = "in the " + done + " decoded transaction" + (done === 1 ? "" : "s") + (oldest ? " back to " + fmtTime((oldest.blockTime || 0) * 1000) : "");

    html += '<div class="progress"><i style="width:' + (target ? Math.round(done / target * 100) : 0) + '%"></i></div>';
    html += '<div class="stats">' +
      '<div class="stat"><div class="k">$' + esc(sym) + ' bought / received</div><div class="v up">' + fmtNum(bought) + '</div><div class="s">' + buys + " tx</div></div>" +
      '<div class="stat"><div class="k">$' + esc(sym) + ' sold / sent</div><div class="v ' + (sold > 0 ? "down" : "") + '">' + fmtNum(sold) + '</div><div class="s">' + sells + " tx</div></div>" +
      '<div class="stat"><div class="k">$' + esc(sym) + ' burned</div><div class="v" style="color:var(--amber)">' + fmtNum(burned) + '</div><div class="s">' + burns + " burn tx (all tokens)</div></div>" +
      '<div class="stat"><div class="k">Wallet history</div><div class="v">' + dev.sigs.length + (dev.historyDone ? "" : "+") + '</div><div class="s">transactions found</div></div>' +
      "</div>";
    html += '<div class="sub" style="margin-top:6px">Totals are ' + esc(scope) + ". " + (dev.decoding ? '<span class="spin"></span> decoding…' : "") + "</div>";

    const otherBurns = Object.keys(burnedOther);
    if (otherBurns.length) {
      html += '<div class="note">This wallet also burned other tokens in this window: ' + otherBurns.map((m) => '<a class="mono" href="' + solscanToken(m) + '" target="_blank" rel="noopener">' + esc(short(m)) + "</a> (" + fmtNum(burnedOther[m]) + ")").join(", ") + ".</div>";
    }
    const topSigner = Object.keys(signers).sort((a, b) => signers[b] - signers[a])[0];
    if (topSigner && signers[topSigner] >= 3 && buys + burns === 0) {
      html += '<div class="note warn">Most of these transactions were signed by <a class="mono" href="' + solscanAcct(topSigner) + '" target="_blank" rel="noopener">' + esc(short(topSigner, 6)) + "</a>, not by this wallet itself (" + signers[topSigner] + " of " + done + '). For pump.fun coins the RugCheck "creator" can be a fee wallet. <button class="btn small" data-dev="' + esc(topSigner) + '">Inspect ' + esc(short(topSigner)) + "</button></div>";
    } else if (topSigner && signers[topSigner] >= 3) {
      html += '<div class="note">Some of these transactions were signed by <a class="mono" href="' + solscanAcct(topSigner) + '" target="_blank" rel="noopener">' + esc(short(topSigner, 6)) + '</a>. <button class="btn small" data-dev="' + esc(topSigner) + '">Inspect ' + esc(short(topSigner)) + "</button></div>";
    }
    if (dev.rateLimited) html += '<div class="note warn">Public RPC rate-limited some lookups, so a few transactions are not decoded. Open them on Solscan to verify.</div>';

    const filters = [["all", "All"], ["trade", "Buys / sells"], ["burn", "Burns"], ["fee", "Creator fees"], ["ref", "Referenced only"]];
    html += '<div class="filters">' + filters.map((f) => '<button class="chip' + (dev.filter === f[0] ? " active" : "") + '" data-devfilter="' + f[0] + '">' + f[1] + "</button>").join("") + "</div>";

    const rows = [];
    dev.sigs.slice(0, target).forEach((s) => {
      const d = dev.decoded.get(s.signature);
      if (!d) { rows.push('<div class="tx"><span class="kind other">…</span><div class="body"><div class="l1"><span class="spin"></span> Decoding</div><div class="l2"><a href="' + solscanTx(s.signature) + '" target="_blank" rel="noopener" class="mono">' + esc(short(s.signature, 6)) + "</a></div></div></div>"); return; }
      if (dev.filter === "trade" && !(d.kind === "buy" || d.kind === "sell")) return;
      if (dev.filter === "burn" && d.kind !== "burn") return;
      if (dev.filter === "fee" && d.kind !== "fee") return;
      if (dev.filter === "ref" && d.kind !== "ref") return;
      let detail = "";
      if (d.missing) detail = "Details unavailable — open on Solscan";
      else if (d.kind === "burn" && d.burnedMint) detail = "Burned " + fmtFull(-(d.deltas[d.burnedMint] || 0)) + (d.burnedMint === state.mint ? " $" + esc(sym) : " of " + esc(short(d.burnedMint))) ;
      else if (d.tok) detail = (d.tok > 0 ? "+" : "") + fmtFull(d.tok) + " $" + esc(sym);
      else if (d.kind === "ref") detail = "Wallet is referenced, but its balances did not change";
      else if (d.kind === "fee") detail = "Creator-fee distribution involving this wallet";
      else if (Math.abs(d.solDelta) > 0.00001) detail = (d.solDelta > 0 ? "+" : "") + d.solDelta.toFixed(4) + " SOL";
      else detail = d.logs.length ? esc(d.logs.slice(0, 2).join(", ")) : "No token balance change for $" + esc(sym);
      const solTxt = !d.missing && Math.abs(d.solDelta) > 0.00001 && d.kind !== "other" ? " · " + (d.solDelta > 0 ? "+" : "") + d.solDelta.toFixed(4) + " SOL" : "";
      rows.push('<div class="tx"><span class="kind ' + d.kind + '">' + esc(d.label) + '</span><div class="body"><div class="l1">' + detail + solTxt + '</div><div class="l2"><span>' + esc(fmtTime(d.time)) + " · " + esc(ago(d.time)) + '</span>' + (d.signed ? "<span>signed by wallet</span>" : (d.signer ? '<span>signed by <span class="mono">' + esc(short(d.signer)) + "</span></span>" : "")) + '<a href="' + solscanTx(s.signature) + '" target="_blank" rel="noopener">Solscan receipt ↗</a></div></div></div>');
    });
    html += '<div class="txlist">' + (rows.length ? rows.join("") : '<div class="note">No transactions of this type in the decoded window.</div>') + "</div>";
    html += '<div class="actions">';
    if (dev.next < dev.sigs.length) html += '<button class="btn small" id="devMore"' + (dev.decoding ? " disabled" : "") + ">Decode 25 more (" + (dev.sigs.length - dev.next) + " left)</button>";
    html += '<a class="btn small" href="' + solscanAcct(dev.wallet) + '#transfers" target="_blank" rel="noopener">Wallet transfers on Solscan ↗</a>';
    html += '<a class="btn small" href="' + solscanToken(state.mint) + '" target="_blank" rel="noopener">Token on Solscan ↗</a></div>';
    html += '<div class="sub" style="margin:8px 0 0">Fetched live ' + esc(fmtTime(dev.fetchedAt)) + " from public Solana RPC. Times shown in ET.</div>";
    el.innerHTML = html;
  }

  /* ---------- ecosystem ---------- */
  function liqOf(p) { return p.liquidity && num(p.liquidity.usd) !== null ? Number(p.liquidity.usd) : null; }
  function txOf(p) { const t = p.txns && p.txns.h24; return t ? (t.buys || 0) + (t.sells || 0) : null; }
  function isDust(p) { const l = liqOf(p); return l !== null && l < DUST_USD; }
  function sortVal(p, key) {
    if (key === "mc") return num(p.marketCap != null ? p.marketCap : p.fdv);
    if (key === "liq") return liqOf(p);
    if (key === "vol") return p.volume ? num(p.volume.h24) : null;
    if (key === "tx") return txOf(p);
    return null;
  }
  function sortPairs(list) {
    return list.slice().sort((a, b) => {
      const va = sortVal(a, state.sortKey), vb = sortVal(b, state.sortKey);
      if (va === null && vb === null) return 0;
      if (va === null) return 1;
      if (vb === null) return -1;
      return (va - vb) * state.sortDir;
    });
  }
  function pairCard(p, child) {
    const t = child ? p.baseToken : null;
    const title = child ? esc(t.name) + ' <small>$' + esc(t.symbol) + "</small>" : esc(dexName(p.dexId)) + ' <small>' + esc(p.baseToken.symbol) + " / " + esc(p.quoteToken.symbol) + "</small>";
    const tx = p.txns && p.txns.h24;
    const l = liqOf(p);
    const badges = '<span class="badge c">' + esc(dexName(p.dexId)) + (p.labels && p.labels.length ? " · " + esc(p.labels.join(", ")) : "") + "</span>" + (isDust(p) ? ' <span class="badge a">dust</span>' : "");
    return '<div class="pcard"><div class="h"><div class="nm">' + title + '</div><div>' + badges + "</div></div>" +
      '<div class="m">' +
      "<div><span>Market cap</span><b>" + fmtUsd(p.marketCap != null ? p.marketCap : p.fdv) + "</b></div>" +
      "<div><span>Liquidity</span><b>" + (l === null ? "not reported" : fmtUsd(l)) + "</b></div>" +
      "<div><span>24h volume</span><b>" + fmtUsd(p.volume && p.volume.h24) + "</b></div>" +
      "<div><span>24h txns</span><b>" + (tx ? '<span class="up">' + tx.buys + '</span> / <span class="down">' + tx.sells + "</span>" : "—") + "</b></div>" +
      (child && p.priceNative ? "<div><span>Price</span><b>" + esc(fmtNum(p.priceNative, 8)) + " " + esc(p.quoteToken.symbol) + "</b></div>" : (!child && p.priceUsd ? "<div><span>Price</span><b>" + fmtUsd(p.priceUsd, { price: true }) + "</b></div>" : "")) +
      "<div><span>24h change</span><b class=\"" + pctClass(p.priceChange && p.priceChange.h24) + "\">" + fmtPct(p.priceChange && p.priceChange.h24) + "</b></div>" +
      "</div>" +
      '<div class="f"><a href="' + esc(p.url) + '" target="_blank" rel="noopener">Chart ↗</a>' +
      (child ? '<a href="' + solscanToken(t.address) + '" target="_blank" rel="noopener">Solscan ↗</a><button class="x" style="color:var(--green);font-weight:700" data-mint="' + esc(t.address) + '">Check in SolProof →</button>' : '<a href="' + solscanAcct(p.pairAddress) + '" target="_blank" rel="noopener">Pool on Solscan ↗</a>') +
      "</div></div>";
  }
  function pairTable(list, child) {
    const head = '<table><thead><tr><th class="l">' + (child ? "Coin" : "Market") + '</th><th class="l">DEX</th><th data-sort="mc">Market cap</th><th data-sort="liq">Liquidity</th><th data-sort="vol">24h vol</th><th data-sort="tx">24h txns</th><th>24h</th><th></th></tr></thead><tbody>';
    const body = list.map((p) => {
      const tx = p.txns && p.txns.h24;
      const l = liqOf(p);
      return "<tr><td class=\"l\"><b>" + (child ? esc(p.baseToken.name) + " <small>$" + esc(p.baseToken.symbol) + "</small>" : esc(p.baseToken.symbol) + " / " + esc(p.quoteToken.symbol)) + "</b>" + (isDust(p) ? ' <span class="badge a">dust</span>' : "") + "</td>" +
        "<td class=\"l\">" + esc(dexName(p.dexId)) + (p.labels && p.labels.length ? " · " + esc(p.labels.join(", ")) : "") + "</td>" +
        "<td>" + fmtUsd(p.marketCap != null ? p.marketCap : p.fdv) + "</td>" +
        "<td>" + (l === null ? "not reported" : fmtUsd(l)) + "</td>" +
        "<td>" + fmtUsd(p.volume && p.volume.h24) + "</td>" +
        "<td>" + (tx ? tx.buys + " / " + tx.sells : "—") + "</td>" +
        '<td class="' + pctClass(p.priceChange && p.priceChange.h24) + '">' + fmtPct(p.priceChange && p.priceChange.h24) + "</td>" +
        '<td><a href="' + esc(p.url) + '" target="_blank" rel="noopener">Chart ↗</a>' + (child ? ' · <button class="x" style="color:var(--green);font-weight:700" data-mint="' + esc(p.baseToken.address) + '">Check →</button>' : "") + "</td></tr>";
    }).join("");
    return head + body + "</tbody></table>";
  }
  function renderEcosystem() {
    const el = $("ecosystem");
    const sym = tokenSymbol() || "token";
    const markets = mainPairs();
    const kids = childPairs();
    const filt = (list) => sortPairs(state.hideDust ? list.filter((p) => !isDust(p)) : list);
    const mShown = filt(markets), kShown = filt(kids);
    const hidden = (markets.length - mShown.length) + (kids.length - kShown.length);
    const dustTotal = markets.filter(isDust).length + kids.filter(isDust).length;

    let html = '<h2>Ecosystem &amp; Paired Markets <span class="src">DexScreener · live</span></h2>' +
      '<p class="sub">Every live market for $' + esc(sym) + " and every coin paired against $" + esc(sym) + ".</p>";
    html += '<div class="toolbar"><button class="btn small' + (state.hideDust ? " on" : "") + '" id="dustBtn">' + (state.hideDust ? "✓ Hide dust (<$" + DUST_USD + " liquidity)" : "Show dust") + "</button>" +
      (state.hideDust && dustTotal ? '<span class="badge a">' + hidden + " dust pair" + (hidden === 1 ? "" : "s") + " hidden</span>" : (!state.hideDust && dustTotal ? '<span class="badge">' + dustTotal + " dust pair" + (dustTotal === 1 ? "" : "s") + " shown</span>" : "")) +
      '<label style="margin-left:auto">Sort <select id="sortSel">' + [["liq", "Liquidity"], ["mc", "Market cap"], ["vol", "24h volume"], ["tx", "24h txns"]].map((o) => '<option value="' + o[0] + '"' + (state.sortKey === o[0] ? " selected" : "") + ">" + o[1] + "</option>").join("") + "</select></label></div>";

    html += '<div class="sect-title">Markets for $' + esc(sym) + ' <span class="badge">' + mShown.length + (mShown.length !== markets.length ? " of " + markets.length : "") + "</span></div>";
    if (!markets.length) html += '<div class="note">DexScreener lists no markets for this token.</div>';
    else if (!mShown.length) html += '<div class="note">All markets are dust. Turn off "Hide dust" to see them.</div>';
    else html += '<div class="plist mob">' + mShown.map((p) => pairCard(p, false)).join("") + '</div><div class="desk">' + pairTable(mShown, false) + "</div>";

    html += '<div class="sect-title">Coins paired against $' + esc(sym) + ' <span class="badge c">' + kShown.length + (kShown.length !== kids.length ? " of " + kids.length : "") + "</span></div>";
    if (!kids.length) html += '<div class="note">No coins on DexScreener are paired against this token.</div>';
    else if (!kShown.length) html += '<div class="note">All paired coins are dust. Turn off "Hide dust" to see them.</div>';
    else {
      html += '<div class="plist mob">' + kShown.map((p) => pairCard(p, true)).join("") + '</div><div class="desk">' + pairTable(kShown, true) + "</div>";
      if (kShown.some((p) => liqOf(p) === null)) html += '<div class="note">Coins still on the pump.fun bonding curve don\'t report USD liquidity, market cap or volume on DexScreener, so those show "not reported" and they are never counted as dust. Their 24h buys/sells are live.</div>';
    }
    el.innerHTML = html;
  }

  /* ---------- share / url ---------- */
  function shareUrl() {
    const u = new URL(location.href);
    u.search = ""; u.hash = "";
    if (state.mint) u.searchParams.set("mint", state.mint);
    return u.toString();
  }
  async function share() {
    const url = shareUrl();
    if (navigator.share && /iPhone|iPad|Android/i.test(navigator.userAgent)) {
      try { await navigator.share({ title: "SolProof" + (tokenSymbol() ? " · $" + tokenSymbol() : ""), url }); return; } catch (e) { if (e && e.name === "AbortError") return; }
    }
    toast((await copyText(url)) ? "Link copied" : url);
  }

  function renderSproofBadge() {
    const box = $("sproofBadge");
    if (OFFICIAL_SPROOF_MINT && isAddr(OFFICIAL_SPROOF_MINT)) {
      box.innerHTML = '$SPROOF mint: <a class="mono" href="?mint=' + esc(OFFICIAL_SPROOF_MINT) + '">' + esc(OFFICIAL_SPROOF_MINT) + "</a>";
    } else { box.innerHTML = ""; }
  }

  /* ---------- events ---------- */
  function handleSubmit() {
    const v = $("q").value.trim();
    if (!v) return;
    if (isAddr(v)) loadMint(v);
    else search(v);
  }
  $("searchForm").addEventListener("submit", (e) => { e.preventDefault(); handleSubmit(); });

  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-mint],[data-copy],[data-unwatch],[data-dev],[data-devfilter],[data-sort],#shareBtn,#watchBtn,#refreshBtn,#dustBtn,#devGo,#devMore");
    if (!t) return;
    if (t.dataset.unwatch) {
      setWatch(getWatch().filter((w) => w.mint !== t.dataset.unwatch)); renderWatch(); if (state.mint) renderOverview(); return;
    }
    if (t.dataset.mint) { $("q").value = ""; loadMint(t.dataset.mint); window.scrollTo({ top: 0, behavior: "smooth" }); return; }
    if (t.dataset.copy) { copyText(t.dataset.copy).then((ok) => toast(ok ? "Copied" : "Copy failed")); return; }
    if (t.dataset.dev) { startDev(t.dataset.dev, "Wallet you chose"); return; }
    if (t.dataset.devfilter) { state.dev.filter = t.dataset.devfilter; renderDevProof(); return; }
    if (t.dataset.sort) { if (state.sortKey === t.dataset.sort) state.sortDir *= -1; else { state.sortKey = t.dataset.sort; state.sortDir = -1; } renderEcosystem(); return; }
    if (t.id === "shareBtn") { share(); return; }
    if (t.id === "watchBtn") { toggleWatch(); return; }
    if (t.id === "refreshBtn") { if (state.mint) loadMint(state.mint, false); return; }
    if (t.id === "dustBtn") { state.hideDust = !state.hideDust; renderEcosystem(); return; }
    if (t.id === "sortSel") return;
    if (t.id === "devGo") {
      const v = ($("devInput").value || "").trim();
      if (!isAddr(v)) { toast("Paste a valid Solana wallet address"); return; }
      startDev(v, "Wallet you entered"); return;
    }
    if (t.id === "devMore") { decodeMore(25); return; }
  });
  document.addEventListener("change", (e) => {
    if (e.target && e.target.id === "sortSel") { state.sortKey = e.target.value; state.sortDir = -1; renderEcosystem(); }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target && e.target.id === "devInput") {
      e.preventDefault();
      const v = (e.target.value || "").trim();
      if (isAddr(v)) startDev(v, "Wallet you entered"); else toast("Paste a valid Solana wallet address");
    }
  });

  renderQuick(); renderWatch(); renderSproofBadge();
  const params = new URLSearchParams(location.search);
  if (params.get("mint")) { $("q").value = params.get("mint"); loadMint(params.get("mint"), false); }
  else if (params.get("q")) { $("q").value = params.get("q"); search(params.get("q")); }
})();
