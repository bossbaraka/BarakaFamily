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
async function consumeRateLimit(request: Request, supabaseUrl: string, serviceKey: string): Promise<boolean> {
  const forwarded = request.headers.get("cf-connecting-ip") || request.headers.get("x-real-ip") || request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown";
  // Separate hash bucket from form submissions so live ID checks do not consume the submission quota.
  const clientHash = await sha256(`baraka-id-check:${forwarded}`);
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
    if (new TextEncoder().encode(raw).byteLength > 1024) return json({ error: "payload_too_large" }, 413, origin);
    const input = JSON.parse(raw);
    if (!input || typeof input !== "object" || Array.isArray(input)) return json({ error: "invalid_payload" }, 400, origin);
    if (Object.keys(input).some((key) => key !== "id_number")) return json({ error: "unexpected_fields" }, 400, origin);
    if (typeof input.id_number !== "string") return json({ error: "invalid_id" }, 400, origin);

    if (!await consumeRateLimit(request, supabaseUrl, serviceKey)) return json({ error: "rate_limited" }, 429, origin);

    const idNumber = normalizeDigits(input.id_number).replace(/\s+/g, "").toLowerCase();
    if (!/^[\p{L}\p{N}][\p{L}\p{N}\-]{3,19}$/u.test(idNumber)) return json({ error: "invalid_id" }, 400, origin);

    const rpcResponse = await fetch(`${supabaseUrl}/rest/v1/rpc/baraka_id_exists`, {
      method: "POST",
      headers: { apikey: serviceKey, Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ p_id_number: idNumber }),
    });
    if (!rpcResponse.ok) return json({ error: "validation_unavailable" }, 503, origin);
    const exists = await rpcResponse.json() === true;
    return json({ exists }, 200, origin);
  } catch (_error) {
    return json({ error: "invalid_request" }, 400, origin);
  }
});
