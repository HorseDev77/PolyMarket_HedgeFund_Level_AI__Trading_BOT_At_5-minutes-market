/**
 * Wallet engine daily runner — run Python job then sleep 24h. For PM2.
 */

import { spawn } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PYTHON_SCRIPT = join(__dirname, "..", "run_daily.py");
const INTERVAL_MS = 24 * 60 * 60 * 1000; // 24h

function runDaily(): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn("python3", [PYTHON_SCRIPT], {
      cwd: join(__dirname, ".."),
      stdio: "inherit",
      env: process.env,
    });
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`wallet-engine exit ${code}`));
    });
    child.on("error", reject);
  });
}

async function loop(): Promise<void> {
  while (true) {
    try {
      console.log("[wallet-engine] Running daily job at", new Date().toISOString());
      await runDaily();
      console.log("[wallet-engine] Done. Sleeping 24h.");
    } catch (err) {
      console.error("[wallet-engine] Error:", err);
    }
    await new Promise((r) => setTimeout(r, INTERVAL_MS));
  }
}

loop().catch((e) => {
  console.error(e);
  process.exit(1);
});
