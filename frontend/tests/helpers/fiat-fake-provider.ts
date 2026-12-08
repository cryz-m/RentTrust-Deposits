import {
  TestnetMockRailProvider,
  type CreateDepositIntentInput,
  type DepositIntent,
  type PaymentRailProvider,
  type PollPaymentIntentInput,
  type PollPaymentIntentResult,
} from "../../server/payments/rail-provider.ts";

/** Injectable provider fault, consumed once per call in FIFO order. */
export type ProviderFault = "TIMEOUT" | "HTTP_500";

export class FakeProviderError extends Error {
  readonly fault: ProviderFault;
  readonly status: number | null;

  constructor(fault: ProviderFault) {
    super(
      fault === "TIMEOUT" ? "Fake provider request timed out." : "Fake provider responded 500.",
    );
    this.name = "FakeProviderError";
    this.fault = fault;
    this.status = fault === "HTTP_500" ? 500 : null;
  }
}

type PollOutcome = Pick<PollPaymentIntentResult, "status" | "providerStatus" | "errorMessage">;

/**
 * Deterministic fake rail provider with scripted failure injection.
 *
 * Wraps the simulated testnet provider (no network, no clock, no randomness) and lets a test queue
 * faults for `createDepositIntent` and `pollStatus`, and pick the poll outcome. It never reports
 * a payment as settled unless the test explicitly asks for it.
 */
export class FakeFiatProvider implements PaymentRailProvider {
  readonly name = "testnet-mock-rail";
  readonly calls = { createDepositIntent: 0, pollStatus: 0 };

  private readonly base = new TestnetMockRailProvider();
  private readonly createFaults: ProviderFault[] = [];
  private readonly pollFaults: ProviderFault[] = [];
  private pollOutcome: PollOutcome = { status: "PENDING", providerStatus: "pending" };

  failNextCreate(...faults: ProviderFault[]): this {
    this.createFaults.push(...faults);
    return this;
  }

  failNextPoll(...faults: ProviderFault[]): this {
    this.pollFaults.push(...faults);
    return this;
  }

  setPollOutcome(outcome: PollOutcome): this {
    this.pollOutcome = outcome;
    return this;
  }

  estimateFees: PaymentRailProvider["estimateFees"] = (input) => this.base.estimateFees(input);
  confirmDeposit: PaymentRailProvider["confirmDeposit"] = (input) =>
    this.base.confirmDeposit(input);
  initiatePayout: PaymentRailProvider["initiatePayout"] = (input) =>
    this.base.initiatePayout(input);

  async createDepositIntent(input: CreateDepositIntentInput): Promise<DepositIntent> {
    this.calls.createDepositIntent += 1;
    const fault = this.createFaults.shift();
    if (fault) throw new FakeProviderError(fault);
    return this.base.createDepositIntent(input);
  }

  async pollStatus(input: PollPaymentIntentInput): Promise<PollPaymentIntentResult> {
    this.calls.pollStatus += 1;
    const fault = this.pollFaults.shift();
    if (fault) throw new FakeProviderError(fault);
    return {
      providerIntentId: input.providerIntentId ?? "intent_fake",
      status: this.pollOutcome.status,
      providerStatus: this.pollOutcome.providerStatus,
      usdcAmount: input.amountUsd,
      errorMessage: this.pollOutcome.errorMessage ?? null,
      rawPayload: { ...this.pollOutcome },
    };
  }
}
