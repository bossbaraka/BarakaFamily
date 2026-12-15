const FORM_KEYS = [
  "full_name", "id_number", "birth_date", "gender", "relation", "phone", "whatsapp", "father_status", "orphan_records",
  "alt_contact", "spouse_name", "branch_name", "family_size", "children_under18", "elderly_60plus",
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
  "full_name", "id_number", "birth_date", "gender", "relation", "phone", "branch_name", "father_status",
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
  father_status: ["على قيد الحياة", "شهيد", "متوفى"],
  relation: ["رب الأسرة", "ربة الأسرة", "ابن أو ابنة", "زوج أو زوجة", "أب أو أم", "ممثل عن الأسرة (قريب أو جار)", "معيل لأرملة شهيد (يُدخل بيانات الأرملة)", "أخرى"],
  governorate: ["المحافظة الوسطى", "خان يونس"],
  shelter_type: ["خيمة أو مظلة", "منزل متضرر جزئيًا", "منزل أو شقة سليمة", "إيواء جماعي (مدرسة أو مبنى)", "مع أقارب أو أصدقاء", "بلا مأوى"],
  tenure: ["ملك", "إيجار", "إقامة مع الغير", "مهجّر من منزله الأصلي"],
  displaced_since: ["أكتوبر – ديسمبر 2023", "خلال 2024", "خلال 2025", "خلال 2026", "لم أُهجّر من منزلي"],
  aid_before: ["نعم", "لا"],
  top_priority: NEED_OPTIONS,
};
const MAX_LENGTHS: Record<string, number> = {
  full_name: 80, id_number: 20, birth_date: 10, father_status: 20, orphan_records: 1000, gender: 10, relation: 80, phone: 20, whatsapp: 20,
  alt_contact: 100, spouse_name: 80, branch_name: 60, family_size: 2, children_under18: 2,
  elderly_60plus: 2, persons_disability: 2, chronic_illness: 2, infants_or_pregnant: 3,
  female_headed: 3, families_in_shelter: 2, governorate: 30, city_or_area: 60, current_displacement_location: 180, landmark: 120,
  shelter_type: 80, tenure: 80, displaced_since: 80, shelter_notes: 400, needs: 400,
  top_priority: 100, needs_details: 500, aid_before: 3, aid_from: 100, injured: 3,
  evacuation_needed: 3, medical_details: 500, mobility_needs: 3, notes: 500, consent: 3,
  accurate: 3, contact_ok: 3,
};
const NUMERIC_RANGES: Record<string, [number, number]> = {
  family_size: [1, 40], children_under18: [0, 30], elderly_60plus: [0, 20],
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
function isValidPhone(value: string): boolean {
  const compact = normalizeDigits(value).replace(/[\s()\-]/g, "");
  return /^\+?[0-9]{7,15}$/.test(compact);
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
    payload.id_number = normalizeDigits(payload.id_number).replace(/\s+/g, "").toLowerCase();
    if (!/^[\p{L}\p{N}][\p{L}\p{N}\-/]{3,19}$/u.test(payload.id_number)) return json({ error: "invalid_id" }, 400, origin);
    const wifeSubmission = payload.gender === "أنثى" && payload.relation === "زوج أو زوجة";
    if (wifeSubmission && !payload.spouse_name) return json({ error: "husband_name_required" }, 400, origin);
    if (!isValidPhone(payload.phone) || (payload.whatsapp && !isValidPhone(payload.whatsapp))) return json({ error: "invalid_phone" }, 400, origin);
    const birth = new Date(payload.birth_date + "T00:00:00Z");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(payload.birth_date) || Number.isNaN(birth.getTime()) || birth.toISOString().slice(0, 10) !== payload.birth_date || birth > new Date()) return json({ error: "invalid_birth_date" }, 400, origin);
    if (payload.orphan_records && !["شهيد", "متوفى"].includes(payload.father_status)) return json({ error: "invalid_orphan_records" }, 400, origin);
    if (payload.orphan_records && !payload.orphan_records.split("\n").every((line) => {
      const match = line.match(/^\s*[\p{L}][\p{L}\s-]{1,78}\s*\|\s*[\p{L}\p{N}\/-]{4,20}\s*\|\s*(\d{4}-\d{2}-\d{2})\s*$/u);
      if (!match) return false;
      const orphanBirth = new Date(match[1] + "T00:00:00Z");
      if (Number.isNaN(orphanBirth.getTime()) || orphanBirth.toISOString().slice(0, 10) !== match[1] || orphanBirth > new Date()) return false;
      const age = new Date().getUTCFullYear() - orphanBirth.getUTCFullYear() - (new Date().getUTCMonth() < orphanBirth.getUTCMonth() || (new Date().getUTCMonth() === orphanBirth.getUTCMonth() && new Date().getUTCDate() < orphanBirth.getUTCDate()) ? 1 : 0);
      return age < 16;
    })) return json({ error: "invalid_orphan_records" }, 400, origin);

    const selectedNeeds = payload.needs.split(/[،,]/).map((item) => item.trim()).filter(Boolean);
    if (!selectedNeeds.length || selectedNeeds.length > NEED_OPTIONS.length || new Set(selectedNeeds).size !== selectedNeeds.length || selectedNeeds.some((item) => !NEED_OPTIONS.includes(item)) || !selectedNeeds.includes(payload.top_priority)) {
      return json({ error: "invalid_needs" }, 400, origin);
    }

    const payloadSize = new TextEncoder().encode(JSON.stringify(payload)).byteLength;
    if (payloadSize > 48 * 1024) return json({ error: "payload_too_large" }, 413, origin);
    payload.source = normalizedOrigin;
    const rpcHeaders = { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json" };
    const existingRefResponse = await fetch(`${supabaseUrl}/rest/v1/baraka_family_submissions?select=ref&ref=eq.${encodeURIComponent(String(input.ref))}&limit=1`, {
      headers: rpcHeaders,
    });
    if (!existingRefResponse.ok) return json({ error: "validation_unavailable" }, 503, origin);
    const existingRefs = await existingRefResponse.json();
    if (Array.isArray(existingRefs) && existingRefs.length) return json({ ok: true, duplicate: true, ref: input.ref }, 200, origin);

    const idCheckResponse = await fetch(`${supabaseUrl}/rest/v1/rpc/baraka_id_exists`, {
      method: "POST", headers: rpcHeaders, body: JSON.stringify({ p_id_number: payload.id_number }),
    });
    if (!idCheckResponse.ok) return json({ error: "validation_unavailable" }, 503, origin);
    if (await idCheckResponse.json() === true) return json({ error: "id_duplicate" }, 409, origin);

    if (wifeSubmission) {
      const husbandCheckResponse = await fetch(`${supabaseUrl}/rest/v1/rpc/baraka_husband_exists`, {
        method: "POST", headers: rpcHeaders, body: JSON.stringify({ p_husband_name: payload.spouse_name }),
      });
      if (!husbandCheckResponse.ok) return json({ error: "validation_unavailable" }, 503, origin);
      if (await husbandCheckResponse.json() === true) return json({ error: "husband_already_registered" }, 409, origin);
    }

    const now = new Date().toISOString();
    const insertResponse = await fetch(`${supabaseUrl}/rest/v1/baraka_family_submissions`, {
      method: "POST",
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify({ ref: input.ref, submitted_at: now, payload }),
    });
    if (insertResponse.status === 409) {
      const conflictBody = await insertResponse.text();
      if (conflictBody.includes("baraka_wife_husband_already_registered")) {
        return json({ error: "husband_already_registered" }, 409, origin);
      }
      if (conflictBody.includes("baraka_family_submissions_id_number_unique")) {
        return json({ error: "id_duplicate" }, 409, origin);
      }
      return json({ error: "submission_conflict" }, 409, origin);
    }
    if (!insertResponse.ok) return json({ error: "submission_failed" }, 500, origin);
    return json({ ok: true, ref: input.ref }, 201, origin);
  } catch (_error) {
    return json({ error: "invalid_request" }, 400, origin);
  }
});