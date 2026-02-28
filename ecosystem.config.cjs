/**
 * PM2 ecosystem — data-collector, data-processor, wallet-engine, feature-engine.
 * Run from repo root: pm2 start ecosystem.config.cjs
 *
 * Prereq: npm install in packages/db and in each service (or from root: npm install)
 */

const path = require("path");
const root = path.resolve(__dirname);

module.exports = {
  apps: [
    {
      name: "data-collector",
      cwd: path.join(root, "services", "data-collector"),
      script: "node_modules/.bin/tsx",
      args: ["src/index.ts"],
      interpreter: "none",
      autorestart: true,
      watch: false,
    },
    {
      name: "data-processor",
      cwd: path.join(root, "services", "data-processor"),
      script: "node_modules/.bin/tsx",
      args: ["src/index.ts"],
      interpreter: "none",
      autorestart: true,
      watch: false,
    },
    {
      name: "wallet-engine",
      cwd: path.join(root, "services", "wallet-engine"),
      script: "node_modules/.bin/tsx",
      args: ["src/run-daily.ts"],
      interpreter: "none",
      autorestart: true,
      watch: false,
    },
    {
      name: "feature-engine",
      cwd: path.join(root, "services", "feature-engine"),
      script: "node_modules/.bin/tsx",
      args: ["src/run.ts"],
      interpreter: "none",
      autorestart: true,
      watch: false,
    },
    {
      name: "dashboard",
      cwd: path.join(root, "services", "dashboard"),
      script: "dist/server.js",
      interpreter: "node",
      autorestart: true,
      watch: false,
      env: { PORT: "4000" },
    },
  ],
};
