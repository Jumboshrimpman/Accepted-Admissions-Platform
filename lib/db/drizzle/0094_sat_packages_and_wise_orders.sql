-- Additive SAT catalog and Wise checkout.
-- Inserts per-tutor 10-session packages at 10% off the stored hourly rate.
-- Creates wise_orders for pending Wise payments. Credits are not granted here.
-- Existing product rows, Stripe ids, and credit ledger rows stay unchanged.

INSERT INTO "sat_products" (
  "slug",
  "name",
  "description",
  "duration_hours",
  "total_price_cents",
  "effective_hourly_rate_cents",
  "active",
  "created_at",
  "updated_at"
)
VALUES
  (
    'sat-eunice-10',
    'SAT 10-session package with Eunice',
    'Ten prepaid 60-minute SAT tutoring credits with Eunice at $117/hour. Save 10% with this 10-session package.',
    10,
    117000,
    11700,
    true,
    now(),
    now()
  ),
  (
    'sat-victoria-10',
    'SAT 10-session package with Victoria',
    'Ten prepaid 60-minute SAT tutoring credits with Victoria at $117/hour. Save 10% with this 10-session package.',
    10,
    117000,
    11700,
    true,
    now(),
    now()
  ),
  (
    'sat-xavier-10',
    'SAT 10-session package with Xavier',
    'Ten prepaid 60-minute SAT tutoring credits with Xavier at $180/hour. Save 10% with this 10-session package.',
    10,
    180000,
    18000,
    true,
    now(),
    now()
  ),
  (
    'sat-nika-10',
    'SAT 10-session package with Nika',
    'Ten prepaid 60-minute SAT tutoring credits with Nika at $117/hour. Save 10% with this 10-session package.',
    10,
    117000,
    11700,
    true,
    now(),
    now()
  ),
  (
    'sat-sophia-lamas-10',
    'SAT 10-session package with Sophia',
    'Ten prepaid 60-minute SAT tutoring credits with Sophia at $162/hour. Save 10% with this 10-session package.',
    10,
    162000,
    16200,
    true,
    now(),
    now()
  )
ON CONFLICT ("slug") DO NOTHING;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "wise_orders" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "client_user_id" uuid NOT NULL,
  "tutor_key" text NOT NULL,
  "product_id" uuid NOT NULL,
  "payment_id" uuid,
  "invoice_id" uuid,
  "duration_hours" numeric NOT NULL,
  "amount_cents" numeric NOT NULL,
  "currency" text DEFAULT 'USD' NOT NULL,
  "status" text DEFAULT 'pending' NOT NULL,
  "reference_code" text NOT NULL,
  "paid_at" timestamp with time zone,
  "canceled_at" timestamp with time zone,
  "paid_by" uuid,
  "canceled_by" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "wise_orders" ADD CONSTRAINT "wise_orders_client_user_id_users_id_fk" FOREIGN KEY ("client_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "wise_orders" ADD CONSTRAINT "wise_orders_product_id_sat_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."sat_products"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "wise_orders" ADD CONSTRAINT "wise_orders_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "wise_orders" ADD CONSTRAINT "wise_orders_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "wise_orders" ADD CONSTRAINT "wise_orders_paid_by_users_id_fk" FOREIGN KEY ("paid_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "wise_orders" ADD CONSTRAINT "wise_orders_canceled_by_users_id_fk" FOREIGN KEY ("canceled_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "wise_orders_reference_code_idx" ON "wise_orders" USING btree ("reference_code");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "wise_orders_payment_id_idx" ON "wise_orders" USING btree ("payment_id");
--> statement-breakpoint
UPDATE "public_content"
SET
  "body" = jsonb_set(
    "body",
    '{satServiceBlurb}',
    '"Explore single SAT sessions and 10-session packages (save 10%), review what happens after checkout, and meet the team to learn about our tutors."'::jsonb
  ),
  "updated_at" = now()
WHERE "slug" = 'home'
  AND "body"->>'satServiceBlurb' ILIKE '%one-session offer%';
--> statement-breakpoint
UPDATE "public_content"
SET
  "body" = jsonb_set(
    "body",
    '{sections}',
    '["Sign in to view SAT tutoring pricing and purchase prepaid session credits.","After payment clears, use credits to schedule with our SAT tutors in the client portal. Single sessions and 10-session packages (save 10%) are available."]'::jsonb
  ),
  "updated_at" = now()
WHERE "slug" = 'sat'
  AND "body"::text ILIKE '%verified Stripe payment%';
