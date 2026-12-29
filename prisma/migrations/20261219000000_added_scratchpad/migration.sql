-- CreateTable
CREATE TABLE "Scratchpad" (
    "content" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "Scratchpad_pkey" PRIMARY KEY ("userId")
);

-- AddForeignKey
ALTER TABLE "Scratchpad" ADD CONSTRAINT "Scratchpad_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
