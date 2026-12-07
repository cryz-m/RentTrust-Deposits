/**
 * Environment-controlled compliance pause.
 *
 * This is intentionally a single, testable helper instead of reading
 * `process.env` deep inside the cron or release service. When enabled it blocks
 * every automatic and manual deposit release, including deposits without holds.
 */
export const COMPLIANCE_KILL_SWITCH_ENV = "COMPLIANCE_KILL_SWITCH";

const TRUTHY_VALUES = new Set(["1", "true", "yes", "on"]);

export function isTruthyFlag(value: string | undefined | null): boolean {
  const normalized = value?.trim().toLowerCase();
  return normalized ? TRUTHY_VALUES.has(normalized) : false;
}

export interface ComplianceControlEnv {
  [key: string]: string | undefined;
}

export function isComplianceKillSwitchEnabled(env: ComplianceControlEnv = process.env): boolean {
  return isTruthyFlag(env[COMPLIANCE_KILL_SWITCH_ENV]);
}

export const COMPLIANCE_KILL_SWITCH_MESSAGE =
  "Compliance kill switch is active; releases are paused.";
