# Feature Engine

- **Offline (Python):** Build historical dataset; for each BTC market at minute 2 compute wallet + momentum features, attach final outcome; save to market_features_minute2.
- **Live (TypeScript):** At minute 2 query clean_trades, wallet_master, raw_btc_prices; compute same feature formulas. Feature_version must match training.

## Usage

```ts
import { buildLiveFeatures } from "@kig/feature-engine";
const { feature_version, wallet_features, momentum_features } = buildLiveFeatures(input);
```
