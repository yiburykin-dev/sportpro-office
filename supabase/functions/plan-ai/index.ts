// Edge Function «plan-ai»: ИИ-помощник планировщика и раздела «Обучение». Ключ Anthropic хранится в секрете ANTHROPIC_API_KEY.
// Вызывать могут только сотрудники Office. У дилеров и других внешних учеников вход есть, но тратить деньги на ИИ они не могут.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const MODEL = Deno.env.get("PLAN_AI_MODEL") || "claude-sonnet-5-5";
const WORKSPACE = Deno.env.get("SPORTPRO_WORKSPACE") || "sportpro-main";

// Своя строка в таблице участников видна только самому участнику (RLS), поэтому проверяем его же входом.
async function isStaff(auth: string, apikey: string) {
  if (!auth) return false;
  const r = await fetch(
    `${Deno.env.get("SUPABASE_URL")}/rest/v1/sportpro_workspace_members?select=role&workspace_id=eq.${encodeURIComponent(WORKSPACE)}`,
    { headers: { apikey, Authorization: auth } },
  );
  if (!r.ok) return false;
  const rows = await r.json();
  return Array.isArray(rows) && rows.length > 0;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const json = (b: unknown, s = 200) =>
    new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
  try {
    const key = Deno.env.get("ANTHROPIC_API_KEY");
    if (!key) return json({ error: "Ключ ANTHROPIC_API_KEY не задан в секретах" }, 500);
    if (!(await isStaff(req.headers.get("Authorization") || "", req.headers.get("apikey") || Deno.env.get("SUPABASE_ANON_KEY") || ""))) return json({ error: "ИИ доступен только сотрудникам Office" }, 403);
    const { prompt, images, docs } = await req.json();
    if (typeof prompt !== "string" || !prompt || prompt.length > 60000) return json({ error: "Некорректный запрос" }, 400);
    const content: unknown[] = [];
    for (const d of (Array.isArray(docs) ? docs : []).slice(0, 2)) {
      if (d?.data && String(d.data).length < 12_000_000) {
        content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: d.data } });
      }
    }
    for (const im of (Array.isArray(images) ? images : []).slice(0, 3)) {
      if (im?.data && im?.type && String(im.data).length < 9_000_000) {
        content.push({ type: "image", source: { type: "base64", media_type: im.type, data: im.data } });
      }
    }
    content.push({ type: "text", text: prompt });
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: MODEL, max_tokens: 8000, messages: [{ role: "user", content }] }),
    });
    const d = await r.json();
    if (!r.ok) return json({ error: d?.error?.message || "Ошибка ИИ " + r.status }, 502);
    const text = (d.content || []).filter((c: { type: string }) => c.type === "text").map((c: { text: string }) => c.text).join("");
    return json({ text, v: 2, cut: d.stop_reason === "max_tokens" });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
