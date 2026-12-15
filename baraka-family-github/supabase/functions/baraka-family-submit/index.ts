const FORM_KEYS = [
  "full_name", "id_number", "birth_year", "gender", "relation", "husband_name", "phone", "whatsapp", "email",
  "alt_contact", "family_name", "family_size", "children_under18", "elderly_60plus",
  "persons_disability", "chronic_illness", "infants_or_pregnant", "female_headed",
  "families_in_shelter", "governorate", "city_or_area", "current_displacement_location", "landmark", "shelter_type", "tenure",
  "displaced_since", "shelter_notes", "needs", "top_priority", "needs_details", "aid_before",
  "aid_from", "injured", "evacuation_needed", "medical_details", "mobility_needs", "notes",
  "consent", "accurate", "contact_ok",
];
const ACCEPTED_KEYS = new Set([
  ...FORM_KEYS, "ref", "submitted_at", "status", "source", "v", "tz", "started_at", "website",
]);
const REQUIRED = [
  "full_name", "id_number", "birth_year", "gender", "relation", "phone", "family_name",
  "family_size", "children_under18", "elderly_60plus", "persons_disability", "chronic_illness",
  "families_in_shelter", "governorate", "city_or_area", "shelter_type", "tenure",
  "displaced_since", "needs", "top_priority", "aid_before",
];
const NEED_OPTIONS = [
  "غذاء ومياه", "خيمة أو مأوى", "فرش وأغطية", "ملابس", "أدوية ومستلزمات طبية", "حليب وحفاضات أطفال",
  "رعاية صحية", "تعليم وأدوات مدرسية", "دعم نفسي", "إزالة ركام أو تأهيل مسكن", "مواصلات",
  "دعم مالي أو تشغيل", "أخرى",
];
const ENUMS: Record<string, string[]> = {
  gender: ["ذكر", "أنثى"],
  relation: ["رب الأسرة", "ربة الأسرة", "ابن أو ابنة", "زوج أو زوجة", "أب أو أم", "ممثل عن الأسرة (قريب أو جار)", "معيل لأرملة شهيد (يُدخل بيانات الأرملة)", "أخرى"],
  governorate: ["شمال غزة", "محافظة غزة", "المحافظة الوسطى", "خان يونس", "رفح", "خارج قطاع غزة"],
  shelter_type: ["خيمة أو مظلة", "منزل متضرر جزئيًا", "منزل أو شقة سليمة", "إيواء جماعي (مدرسة أو مبنى)", "مع أقارب أو أصدقاء", "بلا مأوى"],
  tenure: ["ملك", "إيجار", "إقامة مع الغير", "مهجّر من منزله الأصلي"],
  displaced_since: ["قبل 7 أكتوبر 2023", "أكتوبر – ديسمبر 2023", "خلال 2024", "خلال 2025", "خلال 2026", "لم أُهجّر من منزلي"],
  aid_before: ["نعم", "لا"],
  top_priority: NEED_OPTIONS,
};
const MAX_LENGTHS: Record<string, number> = {
  full_name: 80, id_number: 20, birth_year: 4, gender: 10, relation: 80, husband_name: 80, phone: 20, whatsapp: 20,
  email: 80, alt_contact: 100, family_name: 60, family_size: 2, children_under18: 2,
  elderly_60plus: 2, persons_disability: 2, chronic_illness: 2, infants_or_pregnant: 3,
  female_headed: 3, families_in_shelter: 2, governorate: 30, city_or_area: 60, current_displacement_location: 180, landmark: 120,
  shelter_type: 80, tenure: 80, displaced_since: 80, shelter_notes: 400, needs: 400,
  top_priority: 100, needs_details: 500, aid_before: 3, aid_from: 100, injured: 3,
  evacuation_needed: 3, medical_details: 500, mobility_needs: 3, notes: 500, consent: 3,
  accurate: 3, contact_ok: 3,
};
const NUMERIC_RANGES: Record<string, [number, number]> = {
  birth_year: [1930, 2015], family_size: [1, 40], children_under18: [0, 30], elderly_60plus: [0, 20],
  persons_disability: [0, 15], chronic_illness: [0, 20], families_in_shelter: [0, 20],
};
const YES_NO_FIELDS = ["infants_or_pregnant", "female_headed", "injured", "evacuation_needed", "mobility_needs", "contact_ok"];
const corsHeaders = {
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

function normalizeOrigin(value: string): string | null {
  const trimmed = value.trim().replace(/\/+$/, "");
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return null;
    if (parsed.origin.toLowerCase() !== trimmed.toLowerCase()) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}
function allowedOrigins(): string[] {
  return (Deno.env.get("BARAKA_ALLOWED_ORIGINS") || "")
    .split(",")
    .map(normalizeOrigin)
    .filter((item): item is string => !!item);
}
function responseHeaders(origin: string | null): Record<string, string> {
  const allowlist = allowedOrigins();
  const normalized = origin ? normalizeOrigin(origin) : null;
  const allowed = allowlist.length > 0 && !!normalized && allowlist.includes(normalized) ? normalized : "null";
  return { ...corsHeaders, "Access-Control-Allow-Origin": allowed, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" };
}
function json(body: unknown, status = 200, origin: string | null = null) {
  return new Response(JSON.stringify(body), { status, headers: responseHeaders(origin) });
}
async function sha256(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
function normalizeDigits(value: string): string {
  return value.replace(/[٠-٩۰-۹]/g, (digit) => {
    const code = digit.codePointAt(0) || 0;
    return String(code >= 0x06f0 ? code - 0x06f0 : code - 0x0660);
  });
}
function normalizeText(value: string, maxLength: number): string {
  return value.replace(/[\u0000-\u001F\u007F]/g, " ").replace(/\s+/g, " ").trim().slice(0, maxLength);
}
const ARABIC_FOLD: Record<string, string> = {
  "أ": "ا", "إ": "ا", "آ": "ا", "ٱ": "ا", "ى": "ي", "ة": "ه", "ؤ": "و", "ئ": "ي",
};
function foldArabic(value: string): string {
  return value
    .replace(/[\u064B-\u065F\u0670\u0640]/g, "")
    .replace(/[أإآٱىةؤئ]/g, (ch) => ARABIC_FOLD[ch] || ch);
}
function normalizeArabic(value: string): string {
  return foldArabic(value).replace(/\s+/g, " ").trim().toLowerCase();
}
function normalizeIdNumber(value: string): string {
  return foldArabic(normalizeDigits(value)).replace(/[\s\-/]+/g, "").toUpperCase();
}
const FAMILY_NAME_REJECTED = new Set(["بركه", "عايله بركه", "ال بركه", "البركه"]);
function isValidPhone(value: string): boolean {
  const compact = normalizeDigits(value).replace(/[\s()\-]/g, "");
  return /^\+?[0-9]{7,15}$/.test(compact);
}
async function restQuery(supabaseUrl: string, serviceKey: string, path: string): Promise<any[]> {
  const result = await fetch(`${supabaseUrl}/rest/v1/${path}`, {
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, Accept: "application/json" },
  });
  if (!result.ok) throw new Error("lookup_failed");
  const data = await result.json();
  return Array.isArray(data) ? data : [];
}
async function consumeRateLimit(request: Request, supabaseUrl: string, serviceKey: string): Promise<boolean> {
  const forwarded = request.headers.get("cf-connecting-ip") || request.headers.get("x-real-ip") || request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown";
  const clientHash = await sha256(`baraka-family:${forwarded}`);
  const result = await fetch(`${supabaseUrl}/rest/v1/rpc/consume_baraka_submission_limit`, {
    method: "POST",
    headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ p_client_hash: clientHash }),
  });
  if (!result.ok) throw new Error("rate_limit_service_unavailable");
  return await result.json() === true;
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("origin");
  const normalizedOrigin = origin ? normalizeOrigin(origin) : null;
  const allowlist = allowedOrigins();
  if (request.method === "OPTIONS") {
    if (allowlist.length === 0) return json({ error: "origin_not_configured" }, 503, origin);
    if (!normalizedOrigin || !allowlist.includes(normalizedOrigin)) return json({ error: "origin_not_allowed" }, 403, origin);
    return new Response("ok", { headers: { ...corsHeaders, "Access-Control-Allow-Origin": normalizedOrigin } });
  }
  if (request.method !== "POST") return json({ error: "method_not_allowed" }, 405, origin);
  if (allowlist.length === 0) return json({ error: "origin_not_configured" }, 503, origin);
  if (!normalizedOrigin || !allowlist.includes(normalizedOrigin)) {
    return json({ error: "origin_not_allowed" }, 403, origin);
  }
  if (!request.headers.get("apikey")) return json({ error: "unauthorized" }, 401, origin);
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) return json({ error: "invalid_content_type" }, 415, origin);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceKey) return json({ error: "service_unavailable" }, 503, origin);

  try {
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > 48 * 1024) return json({ error: "payload_too_large" }, 413, origin);
    const input = JSON.parse(raw);
    if (!input || typeof input !== "object" || Array.isArray(input)) return json({ error: "invalid_payload" }, 400, origin);
    if (Object.keys(input).some((key) => !ACCEPTED_KEYS.has(key))) return json({ error: "unexpected_fields" }, 400, origin);
    if (typeof input.website === "string" && input.website.trim()) return json({ error: "invalid_submission" }, 400, origin);

    if (!await consumeRateLimit(request, supabaseUrl, serviceKey)) return json({ error: "rate_limited" }, 429, origin);
    if (!/^BRK-\d{4}-\d{5}$/.test(String(input.ref || ""))) return json({ error: "invalid_submission" }, 400, origin);
    const started = Date.parse(String(input.started_at || ""));
    const elapsed = Date.now() - started;
    if (!Number.isFinite(started) || elapsed < 4000 || elapsed > 6 * 60 * 60 * 1000) return json({ error: "invalid_submission" }, 400, origin);

    const payload: Record<string, string> = {};
    for (const key of FORM_KEYS) {
      const value = input[key] == null ? "" : input[key];
      if (typeof value !== "string") return json({ error: "invalid_payload" }, 400, origin);
      payload[key] = normalizeText(value, MAX_LENGTHS[key]);
    }
    if (REQUIRED.some((key) => !payload[key])) return json({ error: "required_fields_missing" }, 400, origin);
    if (payload.consent !== "نعم" || payload.accurate !== "نعم") return json({ error: "consent_required" }, 400, origin);
    if (ENUMS.gender.indexOf(payload.gender) < 0 || ENUMS.relation.indexOf(payload.relation) < 0 || ENUMS.governorate.indexOf(payload.governorate) < 0 || ENUMS.shelter_type.indexOf(payload.shelter_type) < 0 || ENUMS.tenure.indexOf(payload.tenure) < 0 || ENUMS.displaced_since.indexOf(payload.displaced_since) < 0 || ENUMS.aid_before.indexOf(payload.aid_before) < 0 || ENUMS.top_priority.indexOf(payload.top_priority) < 0) {
      return json({ error: "invalid_choice" }, 400, origin);
    }
    if (YES_NO_FIELDS.some((key) => payload[key] !== "نعم" && payload[key] !== "لا")) return json({ error: "invalid_choice" }, 400, origin);

    for (const [key, range] of Object.entries(NUMERIC_RANGES)) {
      if (!/^[0-9]+$/.test(normalizeDigits(payload[key]))) return json({ error: "invalid_number" }, 400, origin);
      const value = Number(normalizeDigits(payload[key]));
      if (!Number.isInteger(value) || value < range[0] || value > range[1]) return json({ error: "invalid_number" }, 400, origin);
      payload[key] = String(value);
    }
    if (!/^[\p{L}\p{N}][\p{L}\p{N}\s\-/]{3,19}$/u.test(payload.id_number)) return json({ error: "invalid_id" }, 400, origin);
    if (!isValidPhone(payload.phone) || (payload.whatsapp && !isValidPhone(payload.whatsapp))) return json({ error: "invalid_phone" }, 400, origin);
    if (payload.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(payload.email)) return json({ error: "invalid_email" }, 400, origin);

    if (FAMILY_NAME_REJECTED.has(normalizeArabic(payload.family_name))) {
      return json({ error: "invalid_family_name" }, 400, origin);
    }
    if (payload.gender === "أنثى" && payload.relation === "زوج أو زوجة" && !payload.husband_name) {
      return json({ error: "husband_required" }, 400, origin);
    }

    const idNorm = normalizeIdNumber(payload.id_number);
    const existingById = await restQuery(
      supabaseUrl,
      serviceKey,
      `baraka_family_submissions?select=id&id_number_norm=eq.${encodeURIComponent(idNorm)}&limit=1`,
    ).catch(() => null);
    if (existingById === null) return json({ error: "submission_failed" }, 500, origin);
    if (existingById.length > 0) return json({ error: "duplicate_id" }, 409, origin);

    const husbandNorm = normalizeArabic(payload.husband_name);
    if (payload.gender === "أنثى" && husbandNorm) {
      const encoded = encodeURIComponent(husbandNorm);
      const byFullName = await restQuery(
        supabaseUrl,
        serviceKey,
        `baraka_family_submissions?select=id&full_name_norm=eq.${encoded}&payload->>gender=eq.${encodeURIComponent("ذكر")}&limit=1`,
      ).catch(() => null);
      const byHusbandName = await restQuery(
        supabaseUrl,
        serviceKey,
        `baraka_family_submissions?select=id&husband_name_norm=eq.${encoded}&limit=1`,
      ).catch(() => null);
      if (byFullName === null || byHusbandName === null) return json({ error: "submission_failed" }, 500, origin);
      if (byFullName.length > 0 || byHusbandName.length > 0) return json({ error: "wife_under_husband" }, 409, origin);
    }

    const selectedNeeds = payload.needs.split(/[،,]/).map((item) => item.trim()).filter(Boolean);
    if (!selectedNeeds.length || selectedNeeds.length > NEED_OPTIONS.length || new Set(selectedNeeds).size !== selectedNeeds.length || selectedNeeds.some((item) => !NEED_OPTIONS.includes(item)) || !selectedNeeds.includes(payload.top_priority)) {
      return json({ error: "invalid_needs" }, 400, origin);
    }

    const payloadSize = new TextEncoder().encode(JSON.stringify(payload)).byteLength;
    if (payloadSize > 48 * 1024) return json({ error: "payload_too_large" }, 413, origin);
    payload.source = normalizedOrigin;
    const now = new Date().toISOString();
    const insertResponse = await fetch(`${supabaseUrl}/rest/v1/baraka_family_submissions`, {
      method: "POST",
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ ref: input.ref, submitted_at: now, payload }),
    });
    if (!insertResponse.ok) {
      const errText = await insertResponse.text().catch(() => "");
      if (errText.includes("wife_under_husband")) return json({ error: "wife_under_husband" }, 409, origin);
      if (errText.includes("baraka_family_submissions_id_number_uidx")) return json({ error: "duplicate_id" }, 409, origin);
      if (insertResponse.status === 409) return json({ ok: true, duplicate: true, ref: input.ref }, 200, origin);
      return json({ error: "submission_failed" }, 500, origin);
    }
    return json({ ok: true, ref: input.ref }, 201, origin);
  } catch (_error) {
    return json({ error: "invalid_request" }, 400, origin);
  }
});