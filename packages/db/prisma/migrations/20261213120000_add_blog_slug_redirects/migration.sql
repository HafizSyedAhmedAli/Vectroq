-- CreateTable
CREATE TABLE "BlogSlugRedirect" (
    "id" TEXT NOT NULL,
    "fromSlug" TEXT NOT NULL,
    "postId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BlogSlugRedirect_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "BlogSlugRedirect_fromSlug_key" ON "BlogSlugRedirect"("fromSlug");

-- CreateIndex
CREATE INDEX "BlogSlugRedirect_postId_idx" ON "BlogSlugRedirect"("postId");

-- AddForeignKey
ALTER TABLE "BlogSlugRedirect" ADD CONSTRAINT "BlogSlugRedirect_postId_fkey" FOREIGN KEY ("postId") REFERENCES "BlogPost"("id") ON DELETE CASCADE ON UPDATE CASCADE;
