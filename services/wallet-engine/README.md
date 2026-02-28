# Wallet Engine

- **Offline (Python):** Run daily. Load clean_trades, join outcomes, compute performance, rolling metrics, decay, clustering; update wallet_master, wallet_performance_rolling, wallet_clusters.
- **Online (TypeScript):** Live engine reads wallet_master (and clusters) only via `loadWalletScoreLookup()`. No heavy computation in live loop.

## Decay logic

- If `rolling_ev < 0.5 * historical_ev` → reduce weight (or decay_flag).
- If negative over last N trades → active = false.

## Usage

- **Daily job:** `python run_daily.py` (set MONGODB_URI).
- **Live:** Import `loadWalletScoreLookup` from this package in live-signal-engine.
