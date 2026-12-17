CREATE TABLE "page_view" (
  "id" SERIAL NOT NULL,
  "at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "path" TEXT NOT NULL,
  "visitor" TEXT NOT NULL,
  "pair_id" INTEGER,
  "mobile" BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT "page_view_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "page_view_at_idx" ON "page_view"("at");
