// Tahseel — send customer emails through Resend (Supabase Edge Function).
// The app calls this with { to, subject, text }. It checks the caller is a signed-in user whose role may
// contact customers, sends the email with Resend, and returns Resend's message id only when Resend accepts it.
// Secrets (Edge Functions → Secrets): RESEND_API_KEY (required), EMAIL_FROM (optional), EMAIL_REPLY_TO (optional).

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

    // 1. Who is calling? Must be signed in, with a role allowed to contact customers.
    const u = await fetch(`${url}/auth/v1/user`, { headers: { Authorization: auth, apikey: anon } });
    if (!u.ok) return json({ error: "Not signed in" }, 401);
    const user = await u.json();
    const p = await fetch(`${url}/rest/v1/profiles?select=role&id=eq.${user.id}`, { headers: { Authorization: auth, apikey: anon } });
    const role = (await p.json())?.[0]?.role;
    if (!["Administrator", "Credit Manager", "AR Accountant", "Collection Officer"].includes(role)) {
      return json({ error: "Your role cannot send customer emails" }, 403);
    }

    // 2. Validate the message.
    const { to, subject, text } = await req.json();
    if (!/^\S+@\S+\.\S+$/.test(String(to ?? "")) || !subject || !text) return json({ error: "Missing recipient, subject or text" }, 400);

    // 3. Send with Resend.
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${Deno.env.get("RESEND_API_KEY")}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: Deno.env.get("EMAIL_FROM") ?? "Tahseel <onboarding@resend.dev>",
        to: [String(to)],
        subject: String(subject).slice(0, 300),
        text: String(text).slice(0, 50000),
        ...(Deno.env.get("EMAIL_REPLY_TO") ? { reply_to: Deno.env.get("EMAIL_REPLY_TO") } : {}),
      }),
    });
    const j = await r.json();
    if (!r.ok || !j?.id) return json({ error: j?.message ?? "Email service refused the message" }, 502);
    return json({ id: j.id });
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e) }, 500);
  }
});
