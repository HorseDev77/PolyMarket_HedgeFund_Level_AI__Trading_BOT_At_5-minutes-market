# Data Processor Service (TypeScript)

- **Stack:** TypeScript (Node.js)
- **Role:** Move raw → clean; run every minute.

## Tasks

- raw_trades → clean_trades
- Align timestamps; assign minute_bucket
- Validate trade fields
- Mark resolved markets; update final outcomes (in raw_markets)

## Usage

```bash
npm run dev
```
