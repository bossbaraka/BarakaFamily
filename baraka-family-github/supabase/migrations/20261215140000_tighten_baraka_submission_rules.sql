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
      'full_name','id_number','birth_year','gender','relation','phone','family_name','family_size',
      'children_under18','elderly_60plus','persons_disability','chronic_illness','families_in_shelter',
      'governorate','city_or_area','shelter_type','tenure','displaced_since','needs','top_priority','aid_before',
      'consent','accurate'
    ]
    AND NOT EXISTS (
      SELECT 1
      FROM unnest(ARRAY[
        'full_name','id_number','birth_year','gender','relation','phone','family_name','family_size',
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
REVOKE ALL ON FUNCTION public.is_valid_baraka_submission(jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_valid_baraka_submission(jsonb) TO service_role;
ALTER TABLE public.baraka_family_submissions
  ADD CONSTRAINT baraka_family_payload_integrity_check CHECK (public.is_valid_baraka_submission(payload)),
  ADD CONSTRAINT baraka_family_payload_size_check CHECK (octet_length(payload::text) <= 49152);
