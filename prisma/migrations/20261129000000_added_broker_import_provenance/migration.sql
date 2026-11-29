CREATE TABLE "BrokerImportRecord" (
 "accountId" TEXT NOT NULL, "userId" TEXT NOT NULL, "key" TEXT NOT NULL,
 "fingerprint" TEXT NOT NULL, "sourceIdentity" TEXT, "orderId" TEXT,
 "outputFingerprint" TEXT NOT NULL, "details" JSONB NOT NULL,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 CONSTRAINT "BrokerImportRecord_pkey" PRIMARY KEY ("accountId","userId","key")
);
CREATE INDEX "BrokerImportRecord_orderId_idx" ON "BrokerImportRecord"("orderId");
CREATE INDEX "BrokerImportRecord_accountId_userId_sourceIdentity_idx" ON "BrokerImportRecord"("accountId","userId","sourceIdentity");
ALTER TABLE "BrokerImportRecord" ADD CONSTRAINT "BrokerImportRecord_accountId_userId_fkey" FOREIGN KEY ("accountId","userId") REFERENCES "Account"("id","userId") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "BrokerImportRecord" ADD CONSTRAINT "BrokerImportRecord_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;
