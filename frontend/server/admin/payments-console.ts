import { scrubSensitive } from "../observability/logger.ts";

/**
 * Read-only data access for the admin payments console (/admin/payments and
 * /admin/reconciliation). This module intentionally exposes no write helper.
 */

export const PAYMENT_INTENT_STATES = [
  "CREATED",
  "PENDING",
  "PROCESSING",
  "CONFIRMED",
  "FAILED",
  "EXPIRED",
  "REFUNDED",
] as const;
export const PAYOUT_STATES = [
  "CREATED",
  "PENDING",
  "PROCESSING",
  "PAID",
  "FAILED",
  "RETURNED",
] as const;
export const WEBHOOK_STATES = ["RECEIVED", "PROCESSED", "IGNORED", "FAILED"] as const;
export const RECONCILIATION_STATES = ["RUNNING", "MATCHED", "MISMATCHED", "FAILED"] as const;

export const CONSOLE_PAGE_SIZE = 100;

export type ConsoleFilters = {
  state?: string;
  provider?: string;
  from?: Date;
  to?: Date;
  depositId?: string;
  userId?: string;
};

type QueryValue = string | string[] | undefined;

function firstValue(value: QueryValue): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  const trimmed = raw?.trim();
  return trimmed ? trimmed.slice(0, 200) : undefined;
}

function parseDate(value: string | undefined): Date | undefined {
  if (!value) return undefined;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

export function parseConsoleFilters(query: Record<string, QueryValue>): ConsoleFilters {
  const filters: ConsoleFilters = {};
  const state = firstValue(query.state);
  const provider = firstValue(query.provider);
  const from = parseDate(firstValue(query.from));
  const rawTo = firstValue(query.to);
  const to = parseDate(rawTo);
  // A date-only upper bound is inclusive of that whole day.
  if (to && rawTo && /^\d{4}-\d{2}-\d{2}$/.test(rawTo)) to.setUTCHours(23, 59, 59, 999);
  const depositId = firstValue(query.deposit);
  const userId = firstValue(query.user);
  if (state) filters.state = state;
  if (provider) filters.provider = provider;
  if (from) filters.from = from;
  if (to) filters.to = to;
  if (depositId) filters.depositId = depositId;
  if (userId) filters.userId = userId;
  return filters;
}

// Rows come from loosely typed Prisma results; fields are normalized in the mappers below.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Row = Record<string, any>;

type FindManyArgs = {
  where?: Record<string, unknown>;
  orderBy?: Record<string, unknown>;
  take?: number;
  select?: Record<string, unknown>;
};

export interface PaymentsConsoleDb {
  paymentIntent: {
    findMany(args: FindManyArgs): Promise<Array<Row>>;
    findUnique(args: {
      where: { id: string };
      select?: Record<string, unknown>;
    }): Promise<Row | null>;
  };
  payout: { findMany(args: FindManyArgs): Promise<Array<Row>> };
  webhookEvent: { findMany(args: FindManyArgs): Promise<Array<Row>> };
  reconciliationRun: {
    findMany(args: FindManyArgs): Promise<Array<Row>>;
    findUnique(args: { where: { id: string } }): Promise<Row | null>;
  };
}

async function defaultDb(): Promise<PaymentsConsoleDb> {
  return (await import("@/server/db")).prisma as unknown as PaymentsConsoleDb;
}

function iso(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

function str(value: unknown): string | null {
  return value === null || value === undefined ? null : String(value);
}

function createdAtRange(filters: ConsoleFilters): { createdAt: Record<string, Date> } | undefined {
  if (!filters.from && !filters.to) return undefined;
  const range: Record<string, Date> = {};
  if (filters.from) range.gte = filters.from;
  if (filters.to) range.lte = filters.to;
  return { createdAt: range };
}

function validState(state: string | undefined, allowed: readonly string[]): string | undefined {
  return state && allowed.includes(state) ? state : undefined;
}

// ---------------------------------------------------------------------------
// Payment intents
// ---------------------------------------------------------------------------

export type PaymentIntentRow = {
  id: string;
  depositRequestId: string;
  userId: string;
  provider: string;
  method: string;
  fiatCurrency: string;
  fiatAmount: string;
  usdcAmount: string;
  status: string;
  failureReason: string | null;
  createdAt: string;
  confirmedAt: string | null;
};

const INTENT_LIST_SELECT = {
  id: true,
  depositRequestId: true,
  userId: true,
  provider: true,
  method: true,
  fiatCurrency: true,
  fiatAmount: true,
  usdcAmount: true,
  status: true,
  failureReason: true,
  createdAt: true,
  confirmedAt: true,
};

function toIntentRow(row: Row): PaymentIntentRow {
  return {
    id: row.id,
    depositRequestId: row.depositRequestId,
    userId: row.userId,
    provider: row.provider,
    method: row.method,
    fiatCurrency: row.fiatCurrency,
    fiatAmount: String(row.fiatAmount),
    usdcAmount: String(row.usdcAmount),
    status: row.status,
    failureReason: str(row.failureReason),
    createdAt: iso(row.createdAt) as string,
    confirmedAt: iso(row.confirmedAt),
  };
}

export async function listPaymentIntents(
  filters: ConsoleFilters,
  db?: PaymentsConsoleDb,
): Promise<PaymentIntentRow[]> {
  const client = db ?? (await defaultDb());
  const state = validState(filters.state, PAYMENT_INTENT_STATES);
  const where: Record<string, unknown> = {
    ...(state ? { status: state } : {}),
    ...(filters.provider ? { provider: filters.provider } : {}),
    ...(filters.depositId ? { depositRequestId: filters.depositId } : {}),
    ...(filters.userId ? { userId: filters.userId } : {}),
    ...createdAtRange(filters),
  };
  const rows = await client.paymentIntent.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: CONSOLE_PAGE_SIZE,
    select: INTENT_LIST_SELECT,
  });
  return rows.map(toIntentRow);
}

export type TimelineEvent = {
  at: string;
  type: "INTENT_CREATED" | "ATTEMPT" | "INTENT_CONFIRMED" | "INTENT_FAILED" | "CHARGEBACK";
  label: string;
  detail: string | null;
};

type TimelineInput = {
  createdAt: Date | string;
  confirmedAt: Date | string | null;
  status: string;
  attempts: Array<{
    id: string;
    providerEvent: string;
    providerStatus: string;
    errorMessage: string | null;
    createdAt: Date | string;
  }>;
  chargebacks: Array<{
    id: string;
    status: string;
    createdAt: Date | string;
    reason?: string | null;
  }>;
};

export function buildPaymentIntentTimeline(input: TimelineInput): TimelineEvent[] {
  const events: TimelineEvent[] = [
    {
      at: iso(input.createdAt) as string,
      type: "INTENT_CREATED",
      label: "Intent created",
      detail: null,
    },
  ];
  for (const attempt of input.attempts) {
    events.push({
      at: iso(attempt.createdAt) as string,
      type: "ATTEMPT",
      label: `${attempt.providerEvent} (${attempt.providerStatus})`,
      detail: attempt.errorMessage ? String(scrubSensitive(attempt.errorMessage)) : null,
    });
  }
  if (input.confirmedAt) {
    events.push({
      at: iso(input.confirmedAt) as string,
      type: "INTENT_CONFIRMED",
      label: "Intent confirmed",
      detail: null,
    });
  }
  for (const chargeback of input.chargebacks) {
    events.push({
      at: iso(chargeback.createdAt) as string,
      type: "CHARGEBACK",
      label: `Chargeback ${chargeback.status}`,
      detail: chargeback.reason ? String(scrubSensitive(chargeback.reason)) : null,
    });
  }
  const sorted = events.sort((a, b) => a.at.localeCompare(b.at));
  if (input.status === "FAILED" && !input.confirmedAt) {
    // Failure has no dedicated timestamp: place it after the last attempt.
    const lastAttemptIndex = sorted.map((e) => e.type).lastIndexOf("ATTEMPT");
    const failure: TimelineEvent = {
      at: sorted[lastAttemptIndex >= 0 ? lastAttemptIndex : 0].at,
      type: "INTENT_FAILED",
      label: "Intent failed",
      detail: null,
    };
    sorted.splice((lastAttemptIndex >= 0 ? lastAttemptIndex : 0) + 1, 0, failure);
  }
  return sorted;
}

export type PaymentIntentDetail = PaymentIntentRow & {
  expiresAt: string | null;
  timeline: TimelineEvent[];
  errors: Array<{ source: "intent" | "attempt"; at: string; message: string }>;
  attempts: Array<{
    id: string;
    providerEvent: string;
    providerStatus: string;
    errorMessage: string | null;
    createdAt: string;
    rawPayload: unknown;
  }>;
  chargebacks: Array<{
    id: string;
    status: string;
    amount: string;
    currency: string;
    reason: string | null;
    createdAt: string;
  }>;
};

export async function getPaymentIntentDetail(
  id: string,
  db?: PaymentsConsoleDb,
): Promise<PaymentIntentDetail | null> {
  const client = db ?? (await defaultDb());
  const row = await client.paymentIntent.findUnique({
    where: { id },
    select: {
      ...INTENT_LIST_SELECT,
      expiresAt: true,
      attempts: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          providerEvent: true,
          providerStatus: true,
          errorMessage: true,
          rawPayload: true,
          createdAt: true,
        },
      },
      chargebacks: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          status: true,
          amount: true,
          currency: true,
          reason: true,
          createdAt: true,
        },
      },
    },
  });
  if (!row) return null;

  const attempts = (row.attempts ?? []) as Array<Row>;
  const chargebacks = (row.chargebacks ?? []) as Array<Row>;
  const errors: PaymentIntentDetail["errors"] = [];
  if (row.failureReason) {
    errors.push({
      source: "intent",
      at: iso(row.createdAt) as string,
      message: String(scrubSensitive(String(row.failureReason))),
    });
  }
  for (const attempt of attempts) {
    if (attempt.errorMessage) {
      errors.push({
        source: "attempt",
        at: iso(attempt.createdAt) as string,
        message: String(scrubSensitive(String(attempt.errorMessage))),
      });
    }
  }

  return {
    ...toIntentRow(row),
    failureReason: row.failureReason ? String(scrubSensitive(String(row.failureReason))) : null,
    expiresAt: iso(row.expiresAt),
    timeline: buildPaymentIntentTimeline({
      createdAt: row.createdAt,
      confirmedAt: row.confirmedAt ?? null,
      status: row.status,
      attempts: attempts as TimelineInput["attempts"],
      chargebacks: chargebacks as TimelineInput["chargebacks"],
    }),
    errors,
    attempts: attempts.map((attempt) => ({
      id: attempt.id,
      providerEvent: attempt.providerEvent,
      providerStatus: attempt.providerStatus,
      errorMessage: attempt.errorMessage
        ? String(scrubSensitive(String(attempt.errorMessage)))
        : null,
      createdAt: iso(attempt.createdAt) as string,
      rawPayload: scrubSensitive(attempt.rawPayload),
    })),
    chargebacks: chargebacks.map((chargeback) => ({
      id: chargeback.id,
      status: chargeback.status,
      amount: String(chargeback.amount),
      currency: chargeback.currency,
      reason: chargeback.reason ? String(scrubSensitive(String(chargeback.reason))) : null,
      createdAt: iso(chargeback.createdAt) as string,
    })),
  };
}

// ---------------------------------------------------------------------------
// Payouts
// ---------------------------------------------------------------------------

export type PayoutRow = {
  id: string;
  depositRequestId: string;
  userId: string;
  provider: string;
  method: string;
  status: string;
  amount: string;
  currency: string;
  retries: number;
  failureReason: string | null;
  createdAt: string;
  paidAt: string | null;
};

export async function listPayouts(
  filters: ConsoleFilters,
  db?: PaymentsConsoleDb,
): Promise<PayoutRow[]> {
  const client = db ?? (await defaultDb());
  const state = validState(filters.state, PAYOUT_STATES);
  const where: Record<string, unknown> = {
    ...(state ? { status: state } : {}),
    ...(filters.provider ? { provider: filters.provider } : {}),
    ...(filters.depositId ? { depositRequestId: filters.depositId } : {}),
    ...(filters.userId ? { beneficiary: { userId: filters.userId } } : {}),
    ...createdAtRange(filters),
  };
  const rows = await client.payout.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: CONSOLE_PAGE_SIZE,
    // Beneficiary account data (encrypted account, holder name) is never selected.
    select: {
      id: true,
      depositRequestId: true,
      provider: true,
      method: true,
      status: true,
      amount: true,
      currency: true,
      retries: true,
      failureReason: true,
      createdAt: true,
      paidAt: true,
      beneficiary: { select: { userId: true } },
    },
  });
  return rows.map((row) => ({
    id: row.id,
    depositRequestId: row.depositRequestId,
    userId: row.beneficiary?.userId ?? "",
    provider: row.provider,
    method: row.method,
    status: row.status,
    amount: String(row.amount),
    currency: row.currency,
    retries: Number(row.retries ?? 0),
    failureReason: row.failureReason ? String(scrubSensitive(String(row.failureReason))) : null,
    createdAt: iso(row.createdAt) as string,
    paidAt: iso(row.paidAt),
  }));
}

// ---------------------------------------------------------------------------
// Webhooks
// ---------------------------------------------------------------------------

export type WebhookRow = {
  id: string;
  provider: string;
  eventId: string;
  eventType: string;
  status: string;
  signatureVerified: boolean;
  errorMessage: string | null;
  payload: unknown;
  createdAt: string;
  processedAt: string | null;
};

/** Webhooks carry no deposit or user reference, so those filters do not apply. */
export async function listWebhookEvents(
  filters: ConsoleFilters,
  db?: PaymentsConsoleDb,
): Promise<WebhookRow[]> {
  const client = db ?? (await defaultDb());
  const state = validState(filters.state, WEBHOOK_STATES);
  const where: Record<string, unknown> = {
    ...(state ? { status: state } : {}),
    ...(filters.provider ? { provider: filters.provider } : {}),
    ...createdAtRange(filters),
  };
  const rows = await client.webhookEvent.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: CONSOLE_PAGE_SIZE,
    select: {
      id: true,
      provider: true,
      eventId: true,
      eventType: true,
      status: true,
      signatureVerified: true,
      errorMessage: true,
      payload: true,
      createdAt: true,
      processedAt: true,
    },
  });
  return rows.map((row) => ({
    id: row.id,
    provider: row.provider,
    eventId: row.eventId,
    eventType: row.eventType,
    status: row.status,
    signatureVerified: Boolean(row.signatureVerified),
    errorMessage: row.errorMessage ? String(scrubSensitive(String(row.errorMessage))) : null,
    payload: scrubSensitive(row.payload),
    createdAt: iso(row.createdAt) as string,
    processedAt: iso(row.processedAt),
  }));
}

// ---------------------------------------------------------------------------
// Reconciliation
// ---------------------------------------------------------------------------

export type ReconciliationRunRow = {
  id: string;
  provider: string;
  status: string;
  periodStart: string;
  periodEnd: string;
  expectedCount: number;
  matchedCount: number;
  mismatchCount: number;
  createdAt: string;
  completedAt: string | null;
};

export type ReconciliationMismatchRow = {
  category: string;
  type: string;
  referenceId: string;
  depositRequestId?: string;
  currency?: string;
  expected?: string;
  actual?: string;
  details: string;
};

export type ReconciliationRunDetail = ReconciliationRunRow & {
  totals: unknown;
  mismatches: ReconciliationMismatchRow[];
};

function toRunRow(row: Row): ReconciliationRunRow {
  return {
    id: row.id,
    provider: row.provider,
    status: row.status,
    periodStart: iso(row.periodStart) as string,
    periodEnd: iso(row.periodEnd) as string,
    expectedCount: Number(row.expectedCount ?? 0),
    matchedCount: Number(row.matchedCount ?? 0),
    mismatchCount: Number(row.mismatchCount ?? 0),
    createdAt: iso(row.createdAt) as string,
    completedAt: iso(row.completedAt),
  };
}

function parseMismatches(value: unknown): ReconciliationMismatchRow[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
    .map((item) => ({
      category: String(item.category ?? ""),
      type: String(item.type ?? ""),
      referenceId: String(item.referenceId ?? ""),
      ...(item.depositRequestId ? { depositRequestId: String(item.depositRequestId) } : {}),
      ...(item.currency ? { currency: String(item.currency) } : {}),
      ...(item.expected !== undefined ? { expected: String(item.expected) } : {}),
      ...(item.actual !== undefined ? { actual: String(item.actual) } : {}),
      details: String(scrubSensitive(String(item.details ?? ""))),
    }));
}

async function findRuns(client: PaymentsConsoleDb, filters: ConsoleFilters) {
  const state = validState(filters.state, RECONCILIATION_STATES);
  const where: Record<string, unknown> = {
    ...(state ? { status: state } : {}),
    ...(filters.provider ? { provider: filters.provider } : {}),
    ...createdAtRange(filters),
  };
  return client.reconciliationRun.findMany({
    where,
    orderBy: { createdAt: "desc" },
    take: CONSOLE_PAGE_SIZE,
  });
}

export async function listReconciliationRuns(
  filters: ConsoleFilters,
  db?: PaymentsConsoleDb,
): Promise<ReconciliationRunRow[]> {
  const client = db ?? (await defaultDb());
  const rows = await findRuns(client, filters);
  return rows.map(toRunRow);
}

export async function getReconciliationRunDetail(
  id: string,
  db?: PaymentsConsoleDb,
): Promise<ReconciliationRunDetail | null> {
  const client = db ?? (await defaultDb());
  const row = await client.reconciliationRun.findUnique({ where: { id } });
  if (!row) return null;
  return {
    ...toRunRow(row),
    totals: scrubSensitive(row.totalsJson),
    mismatches: parseMismatches(row.mismatchesJson),
  };
}

export type CsvRun = Pick<
  ReconciliationRunRow,
  "id" | "provider" | "status" | "periodStart" | "periodEnd"
> & { mismatches: ReconciliationMismatchRow[] };

export async function listReconciliationRunsWithMismatches(
  filters: ConsoleFilters,
  db?: PaymentsConsoleDb,
): Promise<CsvRun[]> {
  const client = db ?? (await defaultDb());
  const rows = await findRuns(client, filters);
  return rows.map((row) => ({ ...toRunRow(row), mismatches: parseMismatches(row.mismatchesJson) }));
}

const CSV_HEADER = [
  "runId",
  "provider",
  "runStatus",
  "periodStart",
  "periodEnd",
  "category",
  "type",
  "referenceId",
  "depositRequestId",
  "currency",
  "expected",
  "actual",
  "details",
];

function csvCell(value: string | undefined): string {
  if (!value) return "";
  // Neutralize spreadsheet formula injection (CWE-1236).
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function buildReconciliationCsv(runs: CsvRun[]): string {
  const lines = [CSV_HEADER.join(",")];
  for (const run of runs) {
    const head = [run.id, run.provider, run.status, run.periodStart, run.periodEnd];
    if (run.mismatches.length === 0) {
      lines.push([...head, "", "", "", "", "", "", "", ""].map(csvCell).join(","));
      continue;
    }
    for (const m of run.mismatches) {
      lines.push(
        [
          ...head,
          m.category,
          m.type,
          m.referenceId,
          m.depositRequestId,
          m.currency,
          m.expected,
          m.actual,
          m.details,
        ]
          .map(csvCell)
          .join(","),
      );
    }
  }
  return `${lines.join("\n")}\n`;
}
