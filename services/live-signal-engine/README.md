# Live Signal Engine (TypeScript)

- **Loop:** For active BTC market, if minute == 2: load active models; compute wallet_probability, momentum_probability, ensemble_probability; fetch Polymarket price; compute edge. If |edge| > threshold → pass to risk-engine; else skip.
- **Must finish under 300ms.**
- **Trading gate:** If no BTC feed, no wallet DB, model not loaded, or MongoDB unreachable → trading disabled automatically.
