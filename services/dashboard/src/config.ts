/**
 * Dashboard config: service health URLs from env.
 */

const DEFAULT_PORTS: Record<string, number> = {
  "data-collector": 3001,
  "data-processor": 3002,
  "feature-engine": 3003,
  "live-signal-engine": 3004,
  "risk-engine": 3005,
  "execution-engine": 3006,
  "monitoring-service": 3007,
};

export const SERVICE_NAMES = Object.keys(DEFAULT_PORTS);

export function getServiceHealthUrl(serviceName: string): string {
  const envKey = `DASHBOARD_${serviceName.toUpperCase().replace(/-/g, "_")}_URL`;
  const url = process.env[envKey];
  if (url && String(url).trim()) return String(url).trim().replace(/\/+$/, "");
  const port = DEFAULT_PORTS[serviceName];
  return `http://localhost:${port}`;
}

export function getPort(): number {
  return parseInt(process.env.PORT ?? "4000", 10);
}
