export const appConfig = {
  name: "RentTrust Deposits",
  environment: process.env.NODE_ENV ?? "development",
  appUrl: process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
  stellarNetwork: process.env.NEXT_PUBLIC_STELLAR_NETWORK ?? "TESTNET",
} as const;
