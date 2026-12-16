// Tahseel — optional AI assistant (Supabase Edge Function).
// It receives a question plus a snapshot of the company's recorded AR data from the app,
// checks that the caller is a signed-in user with a role, and asks Anthropic's API for an answer.
// Secrets to set in Supabase (Edge Functions → Secrets): ANTHROPIC_API_KEY (required), AI_MODEL (optional).

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const anon = Deno.env.get("SUPABASE_ANON_KEY")!;
    const auth = req.headers.get("Authorization") ?? "";

    // 1. Who is calling? Must be signed in and have a role other than Pending.
    const u = await fetch(`${url}/auth/v1/user`, { headers: { Authorization: auth, apikey: anon } });
    if (!u.ok) return json({ error: "Not signed in" }, 401);
    const user = await u.json();
    const p = await fetch(`${url}/rest/v1/profiles?select=role&id=eq.${user.id}`, { headers: { Authorization: auth, apikey: anon } });
    const prof = (await p.json())?.[0];
    if (!prof || prof.role === "Pending") return json({ error: "No role assigned" }, 403);

    // 2. Ask the model, using only the data the app sent.
    const { question, context, lang } = await req.json();
    const system =
      `You are the AI accounting assistant inside Tahseel, an accounts receivable and credit management app. ` +
      `Answer ONLY from the JSON data provided. Never invent figures; if something needed is missing, say exactly what is missing. ` +
      `Show calculations step by step when you compute something, and label predictions as estimates. ` +
      `Amounts are in the currency given in the data. Be concise and practical; plain text, short paragraphs or bullets, no tables. ` +
      (lang === "ar" ? "Reply in clear Modern Standard Arabic." : "Reply in English.");
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": Deno.env.get("ANTHROPIC_API_KEY")!,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: Deno.env.get("AI_MODEL") ?? "claude-sonnet-5-5",
        max_tokens: 1200,
        system,
        messages: [{ role: "user", content: `Data (JSON):\n${JSON.stringify(context).slice(0, 180000)}\n\nQuestion: ${String(question).slice(0, 2000)}` }],
      }),
    });
    const j = await r.json();
    if (!r.ok) return json({ error: j?.error?.message ?? "AI service error" }, 502);
    const text = (j.content ?? []).filter((c: { type: string }) => c.type === "text").map((c: { text: string }) => c.text).join("\n");
    return json({ text });
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e) }, 500);
  }
});
