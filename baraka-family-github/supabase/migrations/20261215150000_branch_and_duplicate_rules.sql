-- Preserve the historical family_name values and backfill the new branch field.
ALTER TABLE public.baraka_family_submissions
  DROP CONSTRAINT IF EXISTS baraka_family_payload_integrity_check;

UPDATE public.baraka_family_submissions
SET payload = jsonb_set(payload, '{branch_name}', to_jsonb('فرع شرق خان يونس'::text), true)
WHERE NOT (payload ? 'branch_name')
   OR COALESCE(btrim(payload ->> 'branch_name'), '') = '';

CREATE OR REPLACE FUNCTION public.is_valid_baraka_submission(p_payload jsonb)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = pg_catalog, public
AS $$
  SELECT COALESCE(
    jsonb_typeof(p_payload) = 'object'
    AND p_payload ?& ARRAY[
      'full_name','id_number','birth_year','gender','relation','phone','branch_name','family_size',
      'children_under18','elderly_60plus','persons_disability','chronic_illness','families_in_shelter',
      'governorate','city_or_area','shelter_type','tenure','displaced_since','needs','top_priority','aid_before',
      'consent','accurate'
    ]
    AND NOT EXISTS (
      SELECT 1
      FROM unnest(ARRAY[
        'full_name','id_number','birth_year','gender','relation','phone','branch_name','family_size',
        'children_under18','elderly_60plus','persons_disability','chronic_illness','families_in_shelter',
        'governorate','city_or_area','shelter_type','tenure','displaced_since','needs','top_priority','aid_before',
        'consent','accurate'
      ]::text[]) AS required(key)
      WHERE jsonb_typeof(p_payload -> required.key) IS DISTINCT FROM 'string'
         OR COALESCE(btrim(p_payload ->> required.key), '') = ''
    )
    AND p_payload ->> 'consent' = 'نعم'
    AND p_payload ->> 'accurate' = 'نعم'
    AND p_payload ->> 'gender' IN ('ذكر', 'أنثى')
    AND p_payload ->> 'aid_before' IN ('نعم', 'لا')
    AND CASE WHEN p_payload ->> 'birth_year' ~ '^[0-9]{4}$'
      THEN (p_payload ->> 'birth_year')::integer BETWEEN 1930 AND 2015 ELSE false END
    AND CASE WHEN p_payload ->> 'family_size' ~ '^[0-9]{1,2}$'
      THEN (p_payload ->> 'family_size')::integer BETWEEN 1 AND 40 ELSE false END
    AND CASE WHEN p_payload ->> 'children_under18' ~ '^[0-9]{1,2}$'
      THEN (p_payload ->> 'children_under18')::integer BETWEEN 0 AND 30 ELSE false END
    AND CASE WHEN p_payload ->> 'elderly_60plus' ~ '^[0-9]{1,2}$'
      THEN (p_payload ->> 'elderly_60plus')::integer BETWEEN 0 AND 20 ELSE false END
    AND CASE WHEN p_payload ->> 'persons_disability' ~ '^[0-9]{1,2}$'
      THEN (p_payload ->> 'persons_disability')::integer BETWEEN 0 AND 15 ELSE false END
    AND CASE WHEN p_payload ->> 'chronic_illness' ~ '^[0-9]{1,2}$'
      THEN (p_payload ->> 'chronic_illness')::integer BETWEEN 0 AND 20 ELSE false END
    AND CASE WHEN p_payload ->> 'families_in_shelter' ~ '^[0-9]{1,2}$'
      THEN (p_payload ->> 'families_in_shelter')::integer BETWEEN 0 AND 20 ELSE false END,
    false
  );
$$;
ALTER TABLE public.baraka_family_submissions
  ADD CONSTRAINT baraka_family_payload_integrity_check
    CHECK (public.is_valid_baraka_submission(payload));

-- Canonical identity comparison: case-insensitive, whitespace-free, and Arabic digits mapped to ASCII.
CREATE OR REPLACE FUNCTION public.normalize_baraka_id(p_value text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = pg_catalog
AS $$
  SELECT lower(regexp_replace(
    translate(COALESCE(p_value, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'),
    '[[:space:]]+', '', 'g'
  ));
$$;

CREATE OR REPLACE FUNCTION public.normalize_baraka_person_name(p_value text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = pg_catalog
AS $$
  SELECT lower(regexp_replace(btrim(COALESCE(p_value, '')), '[[:space:]]+', ' ', 'g'));
$$;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.baraka_family_submissions
    GROUP BY public.normalize_baraka_id(payload ->> 'id_number')
    HAVING public.normalize_baraka_id(payload ->> 'id_number') <> '' AND count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Cannot enable unique identity numbers: existing duplicate IDs must be reviewed and resolved by an authorized data steward first.';
  END IF;
END;
$$;

CREATE UNIQUE INDEX IF NOT EXISTS baraka_family_submissions_id_number_unique
  ON public.baraka_family_submissions (public.normalize_baraka_id(payload ->> 'id_number'))
  WHERE public.normalize_baraka_id(payload ->> 'id_number') <> '';

CREATE OR REPLACE FUNCTION public.baraka_id_exists(p_id_number text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.baraka_family_submissions
    WHERE public.normalize_baraka_id(payload ->> 'id_number') = public.normalize_baraka_id(p_id_number)
  );
$$;
REVOKE ALL ON FUNCTION public.baraka_id_exists(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.baraka_id_exists(text) TO service_role;

CREATE OR REPLACE FUNCTION public.baraka_husband_exists(p_husband_name text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.baraka_family_submissions
    WHERE payload ->> 'gender' = 'ذكر'
      AND public.normalize_baraka_person_name(payload ->> 'full_name') = public.normalize_baraka_person_name(p_husband_name)
  );
$$;
REVOKE ALL ON FUNCTION public.baraka_husband_exists(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.baraka_husband_exists(text) TO service_role;

CREATE OR REPLACE FUNCTION public.enforce_baraka_spouse_submission_rule()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_lock_name text;
BEGIN
  -- Serialize a husband's own submission and a wife's check against that same name.
  IF NEW.payload ->> 'gender' = 'ذكر' THEN
    v_lock_name := public.normalize_baraka_person_name(NEW.payload ->> 'full_name');
  ELSIF NEW.payload ->> 'gender' = 'أنثى' AND NEW.payload ->> 'relation' = 'زوج أو زوجة' THEN
    v_lock_name := public.normalize_baraka_person_name(NEW.payload ->> 'spouse_name');
    IF v_lock_name = '' THEN
      RAISE EXCEPTION 'baraka_wife_husband_name_required'
        USING ERRCODE = '23514', CONSTRAINT = 'baraka_wife_husband_name_required';
    END IF;
  ELSE
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(v_lock_name, 0));

  IF NEW.payload ->> 'gender' = 'أنثى' AND EXISTS (
    SELECT 1 FROM public.baraka_family_submissions
    WHERE payload ->> 'gender' = 'ذكر'
      AND public.normalize_baraka_person_name(payload ->> 'full_name') = v_lock_name
  ) THEN
    RAISE EXCEPTION 'baraka_wife_husband_already_registered'
      USING ERRCODE = '23505', CONSTRAINT = 'baraka_wife_husband_already_registered';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.enforce_baraka_spouse_submission_rule() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS baraka_spouse_submission_rule ON public.baraka_family_submissions;
CREATE TRIGGER baraka_spouse_submission_rule
  BEFORE INSERT ON public.baraka_family_submissions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_baraka_spouse_submission_rule();
