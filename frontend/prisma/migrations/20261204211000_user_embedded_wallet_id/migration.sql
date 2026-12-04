-- Provider handle for the user's embedded wallet (e.g. Privy wallet id), required for raw_sign.
ALTER TABLE "User" ADD COLUMN "embeddedWalletId" TEXT;
CREATE UNIQUE INDEX "User_embeddedWalletId_key" ON "User"("embeddedWalletId");
