// Vercel serverless function: forwards the page's AI requests to Groq.
// The API key stays on the server (set GROQ_API_KEY in the project's environment variables).
// Groq's API is OpenAI-compatible, so another provider works by changing AI_URL and AI_MODEL.
const AI_URL = process.env.AI_URL || "https://api.groq.com/openai/v1/chat/completions";
const AI_MODEL = process.env.AI_MODEL || "openai/gpt-oss-120b"; // check your provider's current model list

// Sites allowed to call this function from a browser. Add more with ALLOWED_ORIGINS (comma separated).
const ORIGINS = ["https://alizaid008.github.io", ...(process.env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean)];
const isAllowed = o => !!o && (ORIGINS.includes(o) || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o) || /^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(o));

// Best-effort limit per visitor (memory is per server instance, so it is a brake, not a guarantee).
const hits = new Map();
const LIMIT = 20, WINDOW = 60_000;
function tooMany(ip) {
  const now = Date.now();
  const list = (hits.get(ip) || []).filter(t => now - t < WINDOW);
  list.push(now);
  hits.set(ip, list);
  if (hits.size > 5000) for (const [k, v] of hits) if (!v.some(t => now - t < WINDOW)) hits.delete(k);
  return list.length > LIMIT;
}

export default async function handler(req, res) {
  const origin = req.headers.origin;
  if (isAllowed(origin)) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "content-type, authorization");
  }
  if (req.method === "OPTIONS") return res.status(204).end();
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  if (origin && !isAllowed(origin)) return res.status(403).json({ error: "this site is not allowed" });
  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "unknown";
  if (tooMany(ip)) return res.status(429).json({ error: "too many requests" });
  const key = process.env.GROQ_API_KEY;
  if (!key) return res.status(500).json({ error: "GROQ_API_KEY is not set" });

  // With sign-in turned on, only signed-in people may use the AI (protects the free quota).
  const SB = process.env.SUPABASE_URL, SBKEY = process.env.SUPABASE_ANON_KEY;
  if (SB && SBKEY) {
    const auth = req.headers.authorization || "";
    if (!auth.startsWith("Bearer ")) return res.status(401).json({ error: "sign in first" });
    try {
      const u = await fetch(SB.replace(/\/$/, "") + "/auth/v1/user", { headers: { authorization: auth, apikey: SBKEY } });
      if (!u.ok) return res.status(401).json({ error: "sign in first" });
    } catch (e) {
      return res.status(502).json({ error: "could not check sign-in" });
    }
  }

  const { messages, json } = req.body || {};
  if (!Array.isArray(messages) || !messages.length || messages.length > 30)
    return res.status(400).json({ error: "messages must be a short list" });
  const clean = messages
    .filter(m => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
    .map(m => ({ role: m.role, content: m.content.slice(0, 20000) }));

  // gpt-oss thinks before it answers, and the thinking counts against max_tokens.
  // Low effort plus a bigger allowance stops long answers (estimates, cards, letters) coming back empty.
  const body = { model: AI_MODEL, messages: clean, temperature: 0.4, max_tokens: 4000 };
  if (/gpt-oss/.test(AI_MODEL)) body.reasoning_effort = "low";
  if (json) body.response_format = { type: "json_object" };

  try {
    const r = await fetch(AI_URL, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: "Bearer " + key },
      body: JSON.stringify(body),
    });
    if (!r.ok) return res.status(r.status === 429 ? 429 : 502).json({ error: "provider error " + r.status });
    const data = await r.json();
    // Nothing is logged or stored here: the private chat promise depends on that.
    const text = data?.choices?.[0]?.message?.content || "";
    if (!text) return res.status(502).json({ error: "empty answer" });
    return res.status(200).json({ text });
  } catch (e) {
    return res.status(502).json({ error: "could not reach the AI provider" });
  }
}
