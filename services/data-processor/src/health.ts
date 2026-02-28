import { createServer } from "node:http";

/**
 * Optional health server for dashboard. If HEALTH_PORT is set, listens on it.
 * GET /health returns 200 and { ok: true, service }.
 */
export function startHealthServer(serviceName: string): void {
  const port = process.env.HEALTH_PORT;
  if (port == null || port === "") return;
  const server = createServer((req, res) => {
    if (req.url === "/health" || req.url === "/health/") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: true, service: serviceName }));
    } else {
      res.writeHead(404);
      res.end();
    }
  });
  server.listen(parseInt(port, 10), () => {
    console.info(`[${serviceName}] Health server on port ${port}`);
  });
}
