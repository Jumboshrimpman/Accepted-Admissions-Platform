-- Hybrid and custom 10-session SAT packages.
-- Additive: new catalog rows and a Wise allocations column. No credit grants.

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
    'sat-complete-xavier-sophia-10',
    'Complete SAT (6 Xavier + 4 Sophia)',
    'Ten prepaid SAT sessions: 6 Xavier + 4 Sophia. Save 10% with this hybrid package.',
    10,
    172800,
    17280,
    true,
    now(),
    now()
  ),
  (
    'sat-complete-xavier-eunice-10',
    'Complete SAT (6 Xavier + 4 Eunice)',
    'Ten prepaid SAT sessions: 6 Xavier + 4 Eunice. Save 10% with this hybrid package.',
    10,
    154800,
    15480,
    true,
    now(),
    now()
  ),
  (
    'sat-custom-10',
    'Custom SAT 10-session package',
    'Ten prepaid SAT sessions split across two tutors. Save 10% with this custom package.',
    10,
    0,
    0,
    true,
    now(),
    now()
  )
ON CONFLICT ("slug") DO NOTHING;
--> statement-breakpoint
ALTER TABLE "wise_orders" ADD COLUMN IF NOT EXISTS "allocations" jsonb DEFAULT '[]'::jsonb NOT NULL;
