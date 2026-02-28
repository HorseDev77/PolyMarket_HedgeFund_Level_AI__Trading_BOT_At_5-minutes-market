import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { getServicesStatus } from "./routes/services-status.js";
import { getHotWallets } from "./routes/hot-wallets.js";
import { getTopWallets } from "./routes/top-wallets.js";
import { getPort } from "./config.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = getPort();

app.use(express.json());

app.get("/api/services/status", getServicesStatus);
app.get("/api/wallet-engine/hot-wallets", getHotWallets);
app.get("/api/wallet-engine/top-wallets", getTopWallets);

const publicDir = path.join(__dirname, "..", "public");
app.use(express.static(publicDir));
app.get("/", (_req, res) => {
  res.sendFile(path.join(publicDir, "index.html"));
});

app.listen(PORT, () => {
  console.info(`[dashboard] Listening on http://localhost:${PORT}`);
});
