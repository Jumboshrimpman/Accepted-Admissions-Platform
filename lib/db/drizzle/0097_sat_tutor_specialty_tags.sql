-- Append SAT specialty tags without removing existing tutor subjects.
-- Xavier Morales: SAT Math
-- Eunice Chon and Nika Raiffe: SAT English, English Learning
-- Idempotent: a second run appends nothing. Retired Xavier rows stay unchanged.

UPDATE "tutor_profiles"
SET
  "subjects" = COALESCE("subjects", '[]'::jsonb) || '["SAT Math"]'::jsonb,
  "updated_at" = now()
WHERE "name" = 'Xavier Morales'
  AND lower("email") NOT LIKE '%@retired.accepted.local'
  AND NOT EXISTS (
    SELECT 1
    FROM jsonb_array_elements_text(COALESCE("subjects", '[]'::jsonb)) AS subject
    WHERE lower(trim(subject)) = 'sat math'
  );
--> statement-breakpoint
UPDATE "tutor_profiles"
SET
  "subjects" = COALESCE("subjects", '[]'::jsonb) || '["SAT English"]'::jsonb,
  "updated_at" = now()
WHERE (
    lower("email") = 'eunice_chon@berkeley.edu'
    OR "name" = 'Eunice Chon'
    OR lower("email") = 'nika.raiffe@gmail.com'
    OR "name" = 'Nika Raiffe'
  )
  AND NOT EXISTS (
    SELECT 1
    FROM jsonb_array_elements_text(COALESCE("subjects", '[]'::jsonb)) AS subject
    WHERE lower(trim(subject)) = 'sat english'
  );
--> statement-breakpoint
UPDATE "tutor_profiles"
SET
  "subjects" = COALESCE("subjects", '[]'::jsonb) || '["English Learning"]'::jsonb,
  "updated_at" = now()
WHERE (
    lower("email") = 'eunice_chon@berkeley.edu'
    OR "name" = 'Eunice Chon'
    OR lower("email") = 'nika.raiffe@gmail.com'
    OR "name" = 'Nika Raiffe'
  )
  AND NOT EXISTS (
    SELECT 1
    FROM jsonb_array_elements_text(COALESCE("subjects", '[]'::jsonb)) AS subject
    WHERE lower(trim(subject)) = 'english learning'
  );
