-- Custom academy reference library (textbooks, school exams, printouts) and school exam analysis reports.
BEGIN;

CREATE TABLE IF NOT EXISTS public.cosmath_studio_library_docs (
  id text PRIMARY KEY,
  academy_id uuid NOT NULL DEFAULT public.cosmath_current_academy_id() REFERENCES public.cosmath_academies(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  category text NOT NULL DEFAULT 'other',
  school_name text,
  exam_year integer,
  exam_term text,
  grade text NOT NULL DEFAULT '고1',
  subject text NOT NULL DEFAULT '공통수학',
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.cosmath_studio_library_docs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cosmath_studio_library_docs FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cosmath_studio_library_docs TO authenticated;

DROP POLICY IF EXISTS studio_library_academy_access ON public.cosmath_studio_library_docs;
CREATE POLICY studio_library_academy_access ON public.cosmath_studio_library_docs
  FOR ALL TO authenticated
  USING (academy_id = public.cosmath_current_academy_id())
  WITH CHECK (academy_id = public.cosmath_current_academy_id());

CREATE INDEX IF NOT EXISTS studio_library_academy_updated
  ON public.cosmath_studio_library_docs (academy_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.cosmath_exam_analyses (
  id text PRIMARY KEY,
  academy_id uuid NOT NULL DEFAULT public.cosmath_current_academy_id() REFERENCES public.cosmath_academies(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 200),
  school_name text NOT NULL DEFAULT '',
  exam_year integer,
  exam_term text,
  payload jsonb NOT NULL CHECK (jsonb_typeof(payload) = 'object'),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.cosmath_exam_analyses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cosmath_exam_analyses FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.cosmath_exam_analyses TO authenticated;

DROP POLICY IF EXISTS exam_analyses_academy_access ON public.cosmath_exam_analyses;
CREATE POLICY exam_analyses_academy_access ON public.cosmath_exam_analyses
  FOR ALL TO authenticated
  USING (academy_id = public.cosmath_current_academy_id())
  WITH CHECK (academy_id = public.cosmath_current_academy_id());

CREATE INDEX IF NOT EXISTS exam_analyses_academy_updated
  ON public.cosmath_exam_analyses (academy_id, updated_at DESC);

NOTIFY pgrst, 'reload schema';
COMMIT;
