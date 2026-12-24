-- Raise Eunice and Nika SAT catalog rates to $150/hour.
-- 10-session packages stay 10% off. Hybrid 6 Xavier + 4 Eunice becomes $1,620.
-- Clears Stripe price IDs when the unit amount changes so Checkout recreates prices.
-- Does not rewrite payments, invoices, receipts, credit ledger rows, or College Consulting.

UPDATE "sat_products"
SET
  "name" = 'SAT 1 hour with Eunice',
  "description" = 'One prepaid 60-minute SAT tutoring credit with Eunice at $150/hour.',
  "duration_hours" = 1,
  "total_price_cents" = 15000,
  "effective_hourly_rate_cents" = 15000,
  "stripe_product_id" = CASE
    WHEN "total_price_cents" IS DISTINCT FROM 15000 THEN NULL
    ELSE "stripe_product_id"
  END,
  "stripe_price_id" = CASE
    WHEN "total_price_cents" IS DISTINCT FROM 15000 THEN NULL
    ELSE "stripe_price_id"
  END,
  "active" = true,
  "updated_at" = now()
WHERE "slug" = 'sat-eunice-60';
--> statement-breakpoint
UPDATE "sat_products"
SET
  "name" = 'SAT 1.5 hours with Eunice',
  "description" = 'One prepaid 90-minute SAT tutoring credit with Eunice at $150/hour.',
  "duration_hours" = 1.5,
  "total_price_cents" = 22500,
  "effective_hourly_rate_cents" = 15000,
  "stripe_product_id" = CASE
    WHEN "total_price_cents" IS DISTINCT FROM 22500 THEN NULL
    ELSE "stripe_product_id"
  END,
  "stripe_price_id" = CASE
    WHEN "total_price_cents" IS DISTINCT FROM 22500 THEN NULL
    ELSE "stripe_price_id"
  END,
  "active" = true,
  "updated_at" = now()
WHERE "slug" = 'sat-eunice-90';
--> statement-breakpoint
UPDATE "sat_products"
SET
  "name" = 'SAT 2 hours with Eunice',
  "description" = 'One prepaid 120-minute SAT tutoring credit with Eunice at $150/hour.',
  "duration_hours" = 2,
  "total_price_cents" = 30000,
  "effective_hourly_rate_cents" = 15000,
  "stripe_product_id" = CASE
    WHEN "total_price_cents" IS DISTINCT FROM 30000 THEN NULL
    ELSE "stripe_product_id"
  END,
  "stripe_price_id" = CASE
    WHEN "total_price_cents" IS DISTINCT FROM 30000 THEN NULL
    ELSE "stripe_price_id"
  END,
  "active" = true,
  "updated_at" = now()
WHERE "slug" = 'sat-eunice-120';
--> statement-breakpoint
UPDATE "sat_products"
SET
  "name" = 'SAT 10-session package with Eunice',
  "description" = 'Ten prepaid 60-minute SAT tutoring credits with Eunice at $135/hour. Save 10% with this 10-session package.',
  "duration_hours" = 10,
  "total_price_cents" = 135000,
  "effective_hourly_rate_cents" = 13500,
  "stripe_product_id" = CASE
    WHEN "total_price_cents" IS DISTINCT FROM 135000 THEN NULL
    ELSE "stripe_product_id"
  END,
  "stripe_price_id" = CASE
    WHEN "total_price_cents" IS DISTINCT FROM 135000 THEN NULL
    ELSE "stripe_price_id"
  END,
  "active" = true,
  "updated_at" = now()
WHERE "slug" = 'sat-eunice-10';
--> statement-breakpoint
UPDATE "sat_products"
SET
  "name" = 'SAT 1 hour with Nika',
  "description" = 'One prepaid 60-minute SAT tutoring credit with Nika at $150/hour.',
  "duration_hours" = 1,
  "total_price_cents" = 15000,
  "effective_hourly_rate_cents" = 15000,
  "stripe_product_id" = CASE
    WHEN "total_price_cents" IS DISTINCT FROM 15000 THEN NULL
    ELSE "stripe_product_id"
  END,
  "stripe_price_id" = CASE
    WHEN "total_price_cents" IS DISTINCT FROM 15000 THEN NULL
    ELSE "stripe_price_id"
  END,
  "active" = true,
  "updated_at" = now()
WHERE "slug" = 'sat-nika-60';
--> statement-breakpoint
UPDATE "sat_products"
SET
  "name" = 'SAT 1.5 hours with Nika',
  "description" = 'One prepaid 90-minute SAT tutoring credit with Nika at $150/hour.',
  "duration_hours" = 1.5,
  "total_price_cents" = 22500,
  "effective_hourly_rate_cents" = 15000,
  "stripe_product_id" = CASE
    WHEN "total_price_cents" IS DISTINCT FROM 22500 THEN NULL
    ELSE "stripe_product_id"
  END,
  "stripe_price_id" = CASE
    WHEN "total_price_cents" IS DISTINCT FROM 22500 THEN NULL
    ELSE "stripe_price_id"
  END,
  "active" = true,
  "updated_at" = now()
WHERE "slug" = 'sat-nika-90';
--> statement-breakpoint
UPDATE "sat_products"
SET
  "name" = 'SAT 2 hours with Nika',
  "description" = 'One prepaid 120-minute SAT tutoring credit with Nika at $150/hour.',
  "duration_hours" = 2,
  "total_price_cents" = 30000,
  "effective_hourly_rate_cents" = 15000,
  "stripe_product_id" = CASE
    WHEN "total_price_cents" IS DISTINCT FROM 30000 THEN NULL
    ELSE "stripe_product_id"
  END,
  "stripe_price_id" = CASE
    WHEN "total_price_cents" IS DISTINCT FROM 30000 THEN NULL
    ELSE "stripe_price_id"
  END,
  "active" = true,
  "updated_at" = now()
WHERE "slug" = 'sat-nika-120';
--> statement-breakpoint
UPDATE "sat_products"
SET
  "name" = 'SAT 10-session package with Nika',
  "description" = 'Ten prepaid 60-minute SAT tutoring credits with Nika at $135/hour. Save 10% with this 10-session package.',
  "duration_hours" = 10,
  "total_price_cents" = 135000,
  "effective_hourly_rate_cents" = 13500,
  "stripe_product_id" = CASE
    WHEN "total_price_cents" IS DISTINCT FROM 135000 THEN NULL
    ELSE "stripe_product_id"
  END,
  "stripe_price_id" = CASE
    WHEN "total_price_cents" IS DISTINCT FROM 135000 THEN NULL
    ELSE "stripe_price_id"
  END,
  "active" = true,
  "updated_at" = now()
WHERE "slug" = 'sat-nika-10';
--> statement-breakpoint
UPDATE "sat_products"
SET
  "name" = 'Complete SAT (6 Xavier + 4 Eunice)',
  "description" = 'Ten prepaid SAT sessions: 6 Xavier + 4 Eunice. Save 10% with this hybrid package.',
  "duration_hours" = 10,
  "total_price_cents" = 162000,
  "effective_hourly_rate_cents" = 16200,
  "stripe_product_id" = CASE
    WHEN "total_price_cents" IS DISTINCT FROM 162000 THEN NULL
    ELSE "stripe_product_id"
  END,
  "stripe_price_id" = CASE
    WHEN "total_price_cents" IS DISTINCT FROM 162000 THEN NULL
    ELSE "stripe_price_id"
  END,
  "active" = true,
  "updated_at" = now()
WHERE "slug" = 'sat-complete-xavier-eunice-10';
