/**
 * Runs once per server instance before it handles requests. In production a
 * missing or simulated integration must stop the process instead of faking
 * payouts, emails or escrows. See server/config/runtime-config.ts.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { assertProductionReadiness, ProductionConfigError } =
    await import("./server/config/runtime-config.ts");
  const { logStructured } = await import("./server/observability/logger.ts");
  try {
    const trustline = await assertProductionReadiness();
    if (trustline && !trustline.ok) {
      logStructured("warn", "startup.platform_trustline_unverified", { reason: trustline.reason });
    }
  } catch (error) {
    // Next would keep the process alive and answer 500 to every request; exit
    // instead so the platform reports a failed start and keeps the old version.
    logStructured("error", "startup.production_config_invalid", {
      problems: error instanceof ProductionConfigError ? error.problems : [String(error)],
    });
    process.exit(1);
  }
}
