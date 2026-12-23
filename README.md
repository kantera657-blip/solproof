# SolProof

Solana Ecosystem & On-Chain Dev-Proof Explorer. Live site: https://kantera657-blip.github.io/solproof/

Static single-page app (no backend). All data is loaded live in the browser from:
- DexScreener API (price, market cap, liquidity, volume, txns, paired markets, search)
- RugCheck API (creator wallet, risk score/flags, LP lock/burn, top holders)
- Public Solana RPC: PublicNode (mint account supply + authorities, wallet signatures, transactions) and Tatum gateway (supply fallback)

Open a coin directly with ?mint=<mint address>.

Config: OFFICIAL_SPROOF_MINT at the top of app.js is empty until $SPROOF launches; when filled in, the footer shows the official mint.

Built by Gwinnypig.
