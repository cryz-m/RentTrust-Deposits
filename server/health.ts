import { appConfig } from "@/lib/env";

export interface HealthStatus {
  status: "ok";
  service: string;
  environment: string;
  stellarNetwork: string;
  timestamp: string;
  uptimeSeconds: number;
}

export function getHealthStatus(): HealthStatus {
  return {
    status: "ok",
    service: "renttrust-deposits",
    environment: appConfig.environment,
    stellarNetwork: appConfig.stellarNetwork,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
  };
}
