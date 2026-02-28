import type { Request, Response } from "express";
import { SERVICE_NAMES, getServiceHealthUrl } from "../config.js";

const HEALTH_TIMEOUT_MS = 2000;

async function checkHealth(url: string): Promise<boolean> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), HEALTH_TIMEOUT_MS);
  try {
    const res = await fetch(`${url}/health`, { signal: controller.signal });
    clearTimeout(timeout);
    return res.ok;
  } catch {
    clearTimeout(timeout);
    return false;
  }
}

export async function getServicesStatus(_req: Request, res: Response): Promise<void> {
  const lastCheck = new Date().toISOString();
  const results = await Promise.all(
    SERVICE_NAMES.map(async (name) => {
      const url = getServiceHealthUrl(name);
      const status = (await checkHealth(url)) ? "up" : "down";
      return { name, status, lastCheck };
    })
  );
  res.json(results);
}
