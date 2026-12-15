-- قواعد إضافية:
-- 1) اسم الفرع بدل اسم العائلة (ورفض القيم التي هي اسم العائلة نفسه).
-- 2) منع تكرار رقم الهوية (بعد تطبيع الأرقام والفراغات والشرطات).
-- 3) إلزام اسم الزوج عند اختيار الصفة «زوج أو زوجة»، ومنع تسجيل الزوجة باسمها
--    إذا كان اسم الزوج مسجلًا مسبقًا في قاعدة البيانات.

-- تطبيع النصوص العربية للمقارنة (إزالة التشكيل والتطويل، توحيد الألف والهمزة والتاء المربوطة، وحّد المسافات)
CREATE OR REPLACE FUNCTION public.baraka_norm_text(p_value text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = pg_catalog, public
AS $$
  SELECT lower(btrim(
    regexp_replace(
      translate(
        regexp_replace(coalesce(p_value, ''), E'[\u064B-\u065F\u0670\u0640]', '', 'g'),
        'أإآٱىةؤئ',
        'اااايهوي'
      ),
      '\s+', ' ', 'g'
    )
  ));
$$;

-- تطبيع رقم الهوية: توحيد الأرقام العربية/الفارسية إلى لاتينية، ورفع حالة الأحرف، وإزالة الفراغات والشرطات والشرطة المائلة
CREATE OR REPLACE FUNCTION public.baraka_norm_id(p_value text)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
SET search_path = pg_catalog, public
AS $$
  SELECT upper(
    regexp_replace(
      translate(
        regexp_replace(coalesce(p_value, ''), E'[\u064B-\u065F\u0670\u0640]', '', 'g'),
        '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹أإآٱىةؤئ',
        '01234567890123456789اااايهوي'
      ),
      '[\s\-/]+', '', 'g'
    )
  );
$$;

REVOKE ALL ON FUNCTION public.baraka_norm_text(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.baraka_norm_id(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.baraka_norm_text(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.baraka_norm_id(text) TO service_role;

-- أعمدة محسوبة تُستخدم للفهارس والقواعد
ALTER TABLE public.baraka_family_submissions
  ADD COLUMN IF NOT EXISTS id_number_norm text GENERATED ALWAYS AS (public.baraka_norm_id(payload ->> 'id_number')) STORED,
  ADD COLUMN IF NOT EXISTS full_name_norm text GENERATED ALWAYS AS (public.baraka_norm_text(payload ->> 'full_name')) STORED,
  ADD COLUMN IF NOT EXISTS husband_name_norm text GENERATED ALWAYS AS (public.baraka_norm_text(payload ->> 'husband_name')) STORED;

-- منع تكرار رقم الهوية (مع فحص واضح إن وُجدت تكرارات قديمة تمنع إنشاء الفهرس الفريد)
DO $$
DECLARE
  v_dupes integer;
BEGIN
  SELECT count(*) INTO v_dupes FROM (
    SELECT id_number_norm
    FROM public.baraka_family_submissions
    WHERE id_number_norm <> ''
    GROUP BY id_number_norm
    HAVING count(*) > 1
  ) AS d;
  IF v_dupes > 0 THEN
    RAISE EXCEPTION 'baraka_duplicate_id_numbers_present: % duplicate normalized id_number value(s) already exist in public.baraka_family_submissions. Resolve duplicates (SELECT id_number_norm, count(*) FROM public.baraka_family_submissions GROUP BY 1 HAVING count(*) > 1) before applying this migration.', v_dupes;
  END IF;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS baraka_family_submissions_id_number_uidx
  ON public.baraka_family_submissions (id_number_norm)
  WHERE id_number_norm IS NOT NULL AND id_number_norm <> '';

CREATE INDEX IF NOT EXISTS baraka_family_submissions_full_name_norm_idx
  ON public.baraka_family_submissions (full_name_norm);

CREATE INDEX IF NOT EXISTS baraka_family_submissions_husband_name_norm_idx
  ON public.baraka_family_submissions (husband_name_norm);

-- منع تسجيل الزوجة باسمها إذا كان اسم الزوج موجودًا مسبقًا في قاعدة البيانات
CREATE OR REPLACE FUNCTION public.enforce_baraka_wife_rule()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
AS $$
DECLARE
  v_husband_norm text := public.baraka_norm_text(NEW.payload ->> 'husband_name');
BEGIN
  -- NEW لم تُحسب أعمدته المحسوبة بعد داخل BEFORE، لذا نطبّع اسم الزوج يدويًا؛
  -- أما الصفوف المخزنة فتستخدم الأعمدة المحسوبة المفهرسة.
  IF (NEW.payload ->> 'gender') = 'أنثى'
     AND v_husband_norm <> ''
     AND EXISTS (
       SELECT 1
       FROM public.baraka_family_submissions s
       WHERE s.id IS DISTINCT FROM NEW.id
         AND (
           (s.payload ->> 'gender' = 'ذكر' AND s.full_name_norm = v_husband_norm)
           OR s.husband_name_norm = v_husband_norm
         )
     )
  THEN
    RAISE EXCEPTION 'wife_under_husband' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.enforce_baraka_wife_rule() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS baraka_family_wife_rule_trg ON public.baraka_family_submissions;
CREATE TRIGGER baraka_family_wife_rule_trg
  BEFORE INSERT OR UPDATE OF payload ON public.baraka_family_submissions
  FOR EACH ROW EXECUTE FUNCTION public.enforce_baraka_wife_rule();

-- تحديث دالة التحقق المخزنة لتشمل اسم الفرع واسم الزوج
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
    AND public.baraka_norm_text(p_payload ->> 'family_name') NOT IN ('بركه', 'عايله بركه', 'ال بركه', 'البركه')
    AND (
      NOT (p_payload ->> 'gender' = 'أنثى' AND p_payload ->> 'relation' = 'زوج أو زوجة')
      OR COALESCE(btrim(p_payload ->> 'husband_name'), '') <> ''
    )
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
