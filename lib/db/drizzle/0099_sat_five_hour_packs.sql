-- SAT purchase catalog: 1 hour, 5 hours, and 10 hours per tutor.
-- Deactivates 90-minute and 120-minute purchase rows. Historical payments,
-- receipts, and prepaid credits stay. Booking still supports 60/90/120 minutes.

UPDATE "sat_products"
SET
  "active" = false,
  "updated_at" = now()
WHERE "slug" IN (
  'sat-eunice-90', 'sat-eunice-120',
  'sat-victoria-90', 'sat-victoria-120',
  'sat-xavier-90', 'sat-xavier-120',
  'sat-nika-90', 'sat-nika-120',
  'sat-sophia-lamas-90', 'sat-sophia-lamas-120'
);
--> statement-breakpoint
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
    'sat-eunice-5',
    'SAT 5 hours with Eunice',
    'Five prepaid 60-minute SAT tutoring credits with Eunice at $150/hour.',
    5,
    75000,
    15000,
    true,
    now(),
    now()
  ),
  (
    'sat-victoria-5',
    'SAT 5 hours with Victoria',
    'Five prepaid 60-minute SAT tutoring credits with Victoria at $130/hour.',
    5,
    65000,
    13000,
    true,
    now(),
    now()
  ),
  (
    'sat-xavier-5',
    'SAT 5 hours with Xavier',
    'Five prepaid 60-minute SAT tutoring credits with Xavier at $200/hour.',
    5,
    100000,
    20000,
    true,
    now(),
    now()
  ),
  (
    'sat-nika-5',
    'SAT 5 hours with Nika',
    'Five prepaid 60-minute SAT tutoring credits with Nika at $150/hour.',
    5,
    75000,
    15000,
    true,
    now(),
    now()
  ),
  (
    'sat-sophia-lamas-5',
    'SAT 5 hours with Sophia',
    'Five prepaid 60-minute SAT tutoring credits with Sophia at $180/hour.',
    5,
    90000,
    18000,
    true,
    now(),
    now()
  )
ON CONFLICT ("slug") DO UPDATE SET
  "name" = EXCLUDED."name",
  "description" = EXCLUDED."description",
  "duration_hours" = EXCLUDED."duration_hours",
  "total_price_cents" = EXCLUDED."total_price_cents",
  "effective_hourly_rate_cents" = EXCLUDED."effective_hourly_rate_cents",
  "active" = true,
  "updated_at" = now();
