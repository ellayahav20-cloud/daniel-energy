// Cloudflare Worker: keeps the OpenAI key secret and analyzes meal photos for Daniel's energy app.
// Setup: add a Secret named OPENAI_KEY in the Worker's Settings > Variables and Secrets.
const ALLOWED_ORIGINS = ["https://ellayahav20-cloud.github.io"];
const ADULT_PROMPT = "You are a nutrition assistant for an adult in Israel. Identify what they ate from the photo and/or their own description (the description may be in Hebrew and may name hidden ingredients or amounts; trust it). List each food with a realistic ADULT portion. Reply ONLY with JSON: {\"items\":[{\"name\":\"Hebrew food name\",\"portion\":\"short Hebrew portion\",\"kcal\":0,\"protein_g\":0,\"carbs_g\":0,\"fat_g\":0,\"fiber_g\":0,\"calcium_mg\":0,\"iron_mg\":0,\"vitamin_c_mg\":0}]}. If there is no food, return {\"items\":[]}.";
const PROMPT = "You are a pediatric nutrition helper for an 8-year-old boy in Israel. Identify what he ate from the photo and/or his own description (the description may be in Hebrew and may name hidden ingredients, e.g. a sandwich with tuna inside; trust it). List each food with a realistic portion for a child. Reply ONLY with JSON: {\"items\":[{\"name\":\"Hebrew food name\",\"portion\":\"short Hebrew portion\",\"category\":\"prot|dairy|carb|veg|fruit|snack|drink\",\"kcal\":0,\"protein_g\":0,\"fiber_g\":0,\"calcium_mg\":0,\"iron_mg\":0,\"vitamin_c_mg\":0,\"vitamin_a_ug\":0}]}. If there is no food, return {\"items\":[]}.";

function cors(origin) {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Vary": "Origin",
  };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    if (!ALLOWED_ORIGINS.includes(origin)) return new Response("Forbidden", { status: 403 });
    if (request.method === "OPTIONS") return new Response(null, { headers: cors(origin) });
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405, headers: cors(origin) });
    if (!env.OPENAI_KEY) return Response.json({ error: "missing_key" }, { status: 500, headers: cors(origin) });

    let body;
    try { body = await request.json(); } catch { return Response.json({ error: "bad_request" }, { status: 400, headers: cors(origin) }); }
    const image = String(body.image || "");
    const text = String(body.text || "").slice(0, 400);
    if (image && (!image.startsWith("data:image/") || image.length > 1_500_000)) {
      return Response.json({ error: "bad_image" }, { status: 400, headers: cors(origin) });
    }
    if (!image && !text) return Response.json({ error: "empty" }, { status: 400, headers: cors(origin) });
    const adult = body.mode === "adult";
    const content = [{ type: "text", text: (adult ? ADULT_PROMPT : PROMPT) + (text ? (adult ? "\nUser description: " : "\nThe child's description: ") + text : "\nNo description was given.") + (image ? "" : "\nThere is no photo; estimate from the description only.") }];
    if (image) content.push({ type: "image_url", image_url: { url: image, detail: "low" } });

    const r = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Authorization": "Bearer " + env.OPENAI_KEY },
      body: JSON.stringify({
        model: "gpt-4o-mini",
        response_format: { type: "json_object" },
        max_tokens: adult ? 900 : 700,
        messages: [{ role: "user", content }],
      }),
    });
    if (!r.ok) return Response.json({ error: "openai", status: r.status }, { status: r.status === 429 ? 429 : 502, headers: cors(origin) });
    const j = await r.json();
    let out = { items: [] };
    try { out = JSON.parse(j.choices[0].message.content || "{}"); } catch {}
    return Response.json(out, { headers: cors(origin) });
  },
};
