// Tahseel — public REST API for ERP / accounting systems (Supabase Edge Function "api").
// Deploy with JWT verification OFF (the API uses its own keys):  supabase functions deploy api --no-verify-jwt
// Auth: "Authorization: Bearer cr_live_..." (or header "x-api-key"). Keys are created by an Administrator in the app.
//
// GET  /v1/summary            company totals            GET /v1/customers[/{id}]   customers with balances and risk
// GET  /v1/aging              aging buckets             GET /v1/writeoffs          approved write-offs
// GET  /v1/invoices[?status=] invoices with balances    GET /v1/inbox/{id}         status of an item you sent
// POST /v1/customers | /v1/invoices | /v1/payments  → accepted (202). The app adds customers and draft invoices automatically;
//      payments wait on the Payments page until an accountant reviews and posts them.
// The company must turn on the ERP connection in Settings → Integrations, otherwise the API answers 403.

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-api-key, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body, null, 2), { status, headers: { ...cors, "Content-Type": "application/json" } });

const URL_ = Deno.env.get("SUPABASE_URL")!;
const SR = Deno.env.get("SERVICE_ROLE_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const rest = (path: string, init: RequestInit = {}) =>
  fetch(`${URL_}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: SR, ...(SR.startsWith("sb_") ? {} : { Authorization: `Bearer ${SR}` }), "Content-Type": "application/json", ...(init.headers ?? {}) },
  });
const sha256 = async (s: string) =>
  Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))).map((b) => b.toString(16).padStart(2, "0")).join("");

const isEmail = (s: unknown) => /^\S+@\S+\.\S+$/.test(String(s ?? ""));
const isDate = (s: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(s ?? ""));
const num = (v: unknown) => typeof v === "number" ? v : Number(v);

function validate(kind: string, p: Record<string, unknown>): string | null {
  if (kind === "customers") {
    if (!p.name) return "name is required";
    if (!isEmail(p.email)) return "a valid email is required";
    if (p.credit_limit != null && !(num(p.credit_limit) >= 0)) return "credit_limit must be a number ≥ 0";
  }
  if (kind === "invoices") {
    if (!p.invoice_no) return "invoice_no is required";
    if (!p.customer) return "customer is required (id, external_id, email or name)";
    if (!isDate(p.invoice_date)) return "invoice_date must be YYYY-MM-DD";
    if (p.due_date != null && !isDate(p.due_date)) return "due_date must be YYYY-MM-DD";
    const lines = p.lines as Array<Record<string, unknown>>;
    if (!Array.isArray(lines) || !lines.length) return "lines must be a non-empty array";
    for (const l of lines) {
      if (!l.description) return "each line needs a description";
      if (!(num(l.quantity) > 0) || !Number.isInteger(num(l.quantity))) return "each line needs a whole-number quantity > 0";
      if (!(num(l.unit_price) >= 0)) return "each line needs unit_price ≥ 0";
    }
  }
  if (kind === "payments") {
    if (!p.customer) return "customer is required";
    if (!(num(p.amount) > 0)) return "amount must be > 0";
    if (!isDate(p.date)) return "date must be YYYY-MM-DD";
  }
  return null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    // 1. Authenticate the API key and find the company.
    const raw = (req.headers.get("x-api-key") ?? req.headers.get("Authorization")?.replace(/^Bearer\s+/i, "") ?? "").trim();
    if (!raw.startsWith("cr_live_")) return json({ error: "Missing or invalid API key" }, 401);
    const kr = await rest(`api_keys?select=id,company_id,name&key_hash=eq.${await sha256(raw)}&revoked=eq.false`);
    const key = (await kr.json())?.[0];
    if (!key) return json({ error: "Invalid or revoked API key" }, 401);
    rest(`api_keys?id=eq.${key.id}`, { method: "PATCH", body: JSON.stringify({ last_used_at: new Date().toISOString() }) });
    const C = key.company_id;

    // 2. Route: /functions/v1/api/v1/<resource>/<id?>
    const url = new URL(req.url);
    const parts = url.pathname.split("/").filter(Boolean);
    const at = parts.lastIndexOf("v1");
    const [res, id] = at >= 0 ? parts.slice(at + 1) : [];

    // Data the app publishes after every save (balances, risk, open invoices).
    const exportData = async () => {
      const r = await rest(`records?select=data&company_id=eq.${C}&collection=eq.meta&id=eq.export`);
      return (await r.json())?.[0]?.data ?? null;
    };

    // The ERP connection is optional: it must be switched on in Settings → Integrations.
    const ex0 = await exportData();
    if (!ex0) return json({ error: "No data published yet. Open Tahseel once so it can publish its data." }, 404);
    if (ex0.erp_enabled !== true) return json({ error: "The ERP connection is turned off. An Administrator can turn it on in Tahseel → Settings → Integrations." }, 403);

    if (req.method === "GET") {
      if (res === "inbox" && id) {
        const r = await rest(`records?select=data&company_id=eq.${C}&collection=eq.inbox&id=eq.${encodeURIComponent(id)}`);
        const it = (await r.json())?.[0]?.data;
        return it ? json({ id: it.id, kind: it.kind, status: it.status, reference: it.ref || null, reason: it.reason || null }) : json({ error: "Not found" }, 404);
      }
      const ex = ex0;
      const meta = { company: ex.company, currency: ex.currency, generated_at: ex.generated_at };
      if (res === "summary") return json({ ...meta, ...ex.summary });
      if (res === "aging") return json({ ...meta, ...(ex.aging ?? {}) });
      if (res === "writeoffs") return json({ ...meta, writeoffs: ex.writeoffs ?? [] });
      if (res === "customers") {
        if (id) {
          const c = ex.customers.find((x: Record<string, unknown>) => x.id === id || x.external_id === id);
          return c ? json({ ...meta, customer: c }) : json({ error: "Customer not found" }, 404);
        }
        return json({ ...meta, customers: ex.customers });
      }
      if (res === "invoices") {
        const st = url.searchParams.get("status");
        const list = st === "open" ? ex.invoices.filter((i: Record<string, number>) => i.balance > 0) : ex.invoices;
        return json({ ...meta, invoices: list });
      }
      return json({ error: "Unknown endpoint" }, 404);
    }

    if (req.method === "POST" && ["customers", "invoices", "payments"].includes(res)) {
      const body = await req.json();
      const items = Array.isArray(body) ? body : [body];
      if (items.length > 200) return json({ error: "Send at most 200 items per request" }, 400);
      const kind = res.slice(0, -1);
      const rows = [], out = [];
      for (const p of items) {
        const err = validate(res, p ?? {});
        if (err) { out.push({ error: err }); continue; }
        const iid = `inb-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
        rows.push({ company_id: C, collection: "inbox", id: iid, updated_by: null,
          data: { id: iid, kind, status: "Pending", received_at: new Date().toISOString(), source: `API · ${key.name}`, payload: p } });
        out.push({ inbox_id: iid, status: "Pending" });
      }
      if (rows.length) {
        const w = await rest("records", { method: "POST", body: JSON.stringify(rows) });
        if (!w.ok) return json({ error: "Could not store the items", detail: await w.text() }, 500);
      }
      const ok = out.filter((o) => "inbox_id" in o).length;
      return json({ received: ok, rejected: out.length - ok, items: out,
        note: "Customers are added to Customers and invoices to Invoices as drafts automatically; payments wait until an accountant reviews and posts them. Poll GET /v1/inbox/{inbox_id} for the result or the rejection reason." }, ok ? 202 : 400);
    }
    return json({ error: "Method or endpoint not supported" }, 405);
  } catch (e) {
    return json({ error: String((e as Error)?.message ?? e) }, 500);
  }
});
