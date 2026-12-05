-- AlterTable
ALTER TABLE "Access" ADD COLUMN "oauthRefreshTokenHash" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Access_oauthRefreshTokenHash_key" ON "Access"("oauthRefreshTokenHash");
