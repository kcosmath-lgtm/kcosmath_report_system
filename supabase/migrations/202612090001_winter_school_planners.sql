-- Dedicated table for Winter School self-study planner reports.
-- Completely isolated from regular lesson/daily/wrong-answer/progress tables;
-- links only to academy_id and student_id for multi-tenant isolation and roster cleanup.
BEGIN;

CREATE TABLE IF NOT EXISTS public.cosmath_winter_planners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  academy_id uuid NOT NULL DEFAULT public.cosmath_current_academy_id() REFERENCES public.cosmath_academies(id) ON DELETE CASCADE,
  student_id text NOT NULL,
  record_date date NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(payload) = 'object'),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (student_id, record_date),
  FOREIGN KEY (student_id, academy_id) REFERENCES public.cosmath_students(id, academy_id) ON DELETE CASCADE
);

ALTER TABLE public.cosmath_winter_planners ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cosmath_winter_planners FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cosmath_winter_planners TO authenticated;

DROP POLICY IF EXISTS winter_planners_academy_access ON public.cosmath_winter_planners;
CREATE POLICY winter_planners_academy_access ON public.cosmath_winter_planners
  FOR ALL TO authenticated
  USING (academy_id = public.cosmath_current_academy_id())
  WITH CHECK (academy_id = public.cosmath_current_academy_id());

CREATE INDEX IF NOT EXISTS winter_planners_academy_date
  ON public.cosmath_winter_planners (academy_id, record_date DESC);

CREATE INDEX IF NOT EXISTS winter_planners_academy_student_date
  ON public.cosmath_winter_planners (academy_id, student_id, record_date DESC);

NOTIFY pgrst, 'reload schema';
COMMIT;
