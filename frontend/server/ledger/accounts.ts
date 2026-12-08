export const LEDGER_ACCOUNTS = {
  GUEST_REFUNDABLE: "GUEST_REFUNDABLE",
  HOST_PAYABLE: "HOST_PAYABLE",
  PLATFORM_FEE_REVENUE: "PLATFORM_FEE_REVENUE",
  NETWORK_FEE_EXPENSE: "NETWORK_FEE_EXPENSE",
  PROVIDER_FEE_EXPENSE: "PROVIDER_FEE_EXPENSE",
  USDC_CLEARING: "USDC_CLEARING",
  FIAT_CLEARING: "FIAT_CLEARING",
} as const;

export const LEDGER_ACCOUNT_CODES = [
  LEDGER_ACCOUNTS.GUEST_REFUNDABLE,
  LEDGER_ACCOUNTS.HOST_PAYABLE,
  LEDGER_ACCOUNTS.PLATFORM_FEE_REVENUE,
  LEDGER_ACCOUNTS.NETWORK_FEE_EXPENSE,
  LEDGER_ACCOUNTS.PROVIDER_FEE_EXPENSE,
  LEDGER_ACCOUNTS.USDC_CLEARING,
  LEDGER_ACCOUNTS.FIAT_CLEARING,
] as const;

export type LedgerAccount = (typeof LEDGER_ACCOUNT_CODES)[number];

export type LedgerAccountCategory = "ASSET" | "LIABILITY" | "REVENUE" | "EXPENSE";
export type LedgerNormalBalance = "DEBIT" | "CREDIT";

export type LedgerAccountMetadata = {
  code: LedgerAccount;
  name: string;
  category: LedgerAccountCategory;
  normalBalance: LedgerNormalBalance;
  description: string;
};

export const LEDGER_ACCOUNT_METADATA: Record<LedgerAccount, LedgerAccountMetadata> = {
  GUEST_REFUNDABLE: {
    code: LEDGER_ACCOUNTS.GUEST_REFUNDABLE,
    name: "Guest Refundable Custody",
    category: "LIABILITY",
    normalBalance: "CREDIT",
    description: "Custodial liability representing deposit funds refundable to the guest.",
  },
  HOST_PAYABLE: {
    code: LEDGER_ACCOUNTS.HOST_PAYABLE,
    name: "Host Payable",
    category: "LIABILITY",
    normalBalance: "CREDIT",
    description: "Liability owed to the host after an approved claim or dispute split.",
  },
  PLATFORM_FEE_REVENUE: {
    code: LEDGER_ACCOUNTS.PLATFORM_FEE_REVENUE,
    name: "Platform Fee Revenue",
    category: "REVENUE",
    normalBalance: "CREDIT",
    description: "Platform fee revenue earned on escrow resolution or fee recovery.",
  },
  NETWORK_FEE_EXPENSE: {
    code: LEDGER_ACCOUNTS.NETWORK_FEE_EXPENSE,
    name: "Network Fee Expense",
    category: "EXPENSE",
    normalBalance: "DEBIT",
    description: "On-chain Stellar and Trustless Work protocol fee expenses.",
  },
  PROVIDER_FEE_EXPENSE: {
    code: LEDGER_ACCOUNTS.PROVIDER_FEE_EXPENSE,
    name: "Provider Fee Expense",
    category: "EXPENSE",
    normalBalance: "DEBIT",
    description: "Fiat on-ramp/off-ramp payment processor fee expenses.",
  },
  USDC_CLEARING: {
    code: LEDGER_ACCOUNTS.USDC_CLEARING,
    name: "USDC Clearing",
    category: "ASSET",
    normalBalance: "DEBIT",
    description: "Clearing and escrow transit account for USDC and FX conversion legs.",
  },
  FIAT_CLEARING: {
    code: LEDGER_ACCOUNTS.FIAT_CLEARING,
    name: "Fiat Clearing",
    category: "ASSET",
    normalBalance: "DEBIT",
    description: "Clearing asset account for settled fiat balances held with PSPs.",
  },
};

const ACCOUNT_SET = new Set<string>(LEDGER_ACCOUNT_CODES);

/** Returns true if `account` is a canonical RentTrust double-entry ledger account code. */
export function isLedgerAccount(account: string): account is LedgerAccount {
  return ACCOUNT_SET.has(account);
}

/** Returns metadata for a canonical ledger account code. */
export function getLedgerAccountMetadata(account: LedgerAccount): LedgerAccountMetadata {
  return LEDGER_ACCOUNT_METADATA[account];
}

/** Computes signed balance in micro-units according to the account's normal balance side. */
export function computeAccountBalanceMicroUnits(
  account: LedgerAccount,
  debitMicro: bigint,
  creditMicro: bigint,
): bigint {
  const { normalBalance } = LEDGER_ACCOUNT_METADATA[account];
  return normalBalance === "DEBIT" ? debitMicro - creditMicro : creditMicro - debitMicro;
}
