/**
 * Runs once per server instance before it handles requests. In production a
 * missing or simulated integration must stop the process instead of faking
 * payouts, emails or escrows. See server/config/runtime-config.ts.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { assertProductionConfig, ProductionConfigError } =
    await import("./server/config/runtime-config.ts");
  const { logStructured } = await import("./server/observability/logger.ts");
  try {
    // Static checks only: the platform USDC trustline needs the network, so it
    // is reported by GET /api/health instead of blocking startup.
    assertProductionConfig();
  } catch (error) {
    // Next would keep the process alive and answer 500 to every request; exit
    // instead so the platform reports a failed start and keeps the old version.
    logStructured("error", "startup.production_config_invalid", {
      problems: error instanceof ProductionConfigError ? error.problems : [String(error)],
    });
    process.exit(1);
  }
}
