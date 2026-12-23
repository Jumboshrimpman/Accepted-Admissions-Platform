-- Additive Wise auto-verification columns.
-- A single Wise transfer can fulfill at most one order.
-- Existing pending/paid rows stay unchanged. Credits are not granted here.

ALTER TABLE "wise_orders" ADD COLUMN IF NOT EXISTS "wise_transaction_id" text;
--> statement-breakpoint
ALTER TABLE "wise_orders" ADD COLUMN IF NOT EXISTS "verification_source" text;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "wise_orders_wise_transaction_id_idx"
  ON "wise_orders" ("wise_transaction_id")
  WHERE "wise_transaction_id" IS NOT NULL;
