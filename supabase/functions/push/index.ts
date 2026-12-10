// supabase/functions/push/index.ts
// 밤 10시 '오늘 엮음' 알림 (Web Push). 앱을 안 열어도 폰에 와요.
// 테이블 push_subs(endpoint pk, code_hash, sub jsonb, hour, updated_at) — 동기화 코드 해시로 sync_store와 연결.
// actions: subscribe {code, sub} · unsubscribe {endpoint} · test {code} · cron (x-cron-secret 헤더, pg_cron이 매시 정각 호출)
import webpush from "npm:web-push@3.6.7";

const URL_ = Deno.env.get("SUPABASE_URL")!;
const SR = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CODE_RE = /^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/;
webpush.setVapidDetails("mailto:clvkdh01@gmail.com", Deno.env.get("VAPID_PUBLIC")!, Deno.env.get("VAPID_PRIVATE")!);

async function hash(code: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("yeokeum:" + code));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
const rest = (path: string, init: RequestInit = {}) => fetch(`${URL_}/rest/v1/${path}`, {
  ...init,
  headers: { apikey: SR, Authorization: `Bearer ${SR}`, "Content-Type": "application/json", ...(init.headers || {}) },
});

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-yeokeum-code, x-cron-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// ── 오늘 요약 만들기 (한국 시간 기준 오늘 0시부터)
type Data = { items?: any[]; issues?: any[] };
const kstMidnight = () => {
  const k = new Date(Date.now() + 9 * 3600e3);
  return new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate()) - 9 * 3600e3).getTime();
};
const clean = (t = "") => t.replace(/\s+-\s+[^-]{1,20}$/, "").trim();
const cut = (t: string, n: number) => (t.length > n ? t.slice(0, n) + "…" : t);

function digest(d: Data) {
  const since = kstMidnight();
  const items = (d.items || []).filter((i) => new Date(i.createdAt).getTime() >= since);
  let fresh = 0, topIssue = "", topN = 0;
  for (const iss of d.issues || []) {
    const n = (iss.followUps || []).filter((f: any) =>
      f.addedAt ? new Date(f.addedAt).getTime() >= since : !f.seen).length;
    fresh += n;
    if (n > topN) { topN = n; topIssue = iss.title; }
  }
  const unopened = [...(d.items || [])].filter((i) => !i.openedAt && i.title)
    .sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""))[0];
  if (!items.length && !fresh) return null;          // 아무것도 없는 날은 안 울림
  const parts = [];
  if (items.length) parts.push(`오늘 ${items.length}개 담았고`);
  if (fresh) parts.push(`${topIssue ? `${cut(topIssue, 14)} 흐름에 ` : ""}새 소식 ${fresh}건`);
  else parts.push("새 소식은 아직 없어요");
  let body = parts.join(", ") + ".";
  if (unopened) body += ` 안 열어본 글: ${cut(clean(unopened.title), 22)}`;
  return { title: "오늘 엮음", body, url: "./?tab=today" };
}

async function sendTo(row: { endpoint: string; sub: any }, msg: object) {
  try {
    await webpush.sendNotification(row.sub, JSON.stringify(msg), { TTL: 3600, urgency: "normal" });
    return "sent";
  } catch (e: any) {
    // 410/404 = 폰에서 알림을 끈 구독 → 정리
    if (e?.statusCode === 410 || e?.statusCode === 404) {
      await rest(`push_subs?endpoint=eq.${encodeURIComponent(row.endpoint)}`, { method: "DELETE" });
      return "gone";
    }
    return "error " + (e?.statusCode || String(e).slice(0, 80));
  }
}

async function loadData(codeHash: string): Promise<Data | null> {
  const r = await rest(`sync_store?code_hash=eq.${codeHash}&select=data`);
  const rows = await r.json();
  return rows?.[0]?.data || null;
}

Deno.serve(async (req) => {
  try { return await handle(req); }
  catch (e) { return Response.json({ error: String(e).slice(0, 300) }, { status: 500, headers: CORS }); }
});

async function handle(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  const J = (b: unknown, status = 200) => Response.json(b, { status, headers: CORS });
  const body = await req.json().catch(() => ({}));
  const { action } = body;

  if (action === "cron") {
    if (req.headers.get("x-cron-secret") !== Deno.env.get("CRON_SECRET")) return J({ error: "no" }, 401);
    const hourKST = (new Date().getUTCHours() + 9) % 24;
    const subs = await (await rest(`push_subs?hour=eq.${hourKST}&select=endpoint,code_hash,sub`)).json();
    const out: Record<string, string> = {};
    const cache = new Map<string, Data | null>();
    for (const s of subs) {
      if (!cache.has(s.code_hash)) cache.set(s.code_hash, await loadData(s.code_hash));
      const msg = cache.get(s.code_hash) && digest(cache.get(s.code_hash)!);
      out[s.endpoint.slice(-12)] = msg ? await sendTo(s, msg) : "quiet";
    }
    return J({ hourKST, n: subs.length, out });
  }

  const c = String(body.code || "").toUpperCase().trim();
  if (action === "unsubscribe") {
    if (body.endpoint) await rest(`push_subs?endpoint=eq.${encodeURIComponent(body.endpoint)}`, { method: "DELETE" });
    return J({ ok: true });
  }
  if (!CODE_RE.test(c)) return J({ error: "sync code required" }, 400);
  const h = await hash(c);

  if (action === "subscribe") {
    const sub = body.sub;
    if (!sub?.endpoint || !sub?.keys?.p256dh) return J({ error: "bad sub" }, 400);
    const hour = Number.isInteger(body.hour) && body.hour >= 0 && body.hour < 24 ? body.hour : 22;
    const r = await rest("push_subs?on_conflict=endpoint", {
      method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
      body: JSON.stringify({ endpoint: sub.endpoint, code_hash: h, sub, hour, updated_at: new Date().toISOString() }),
    });
    return r.ok ? J({ ok: true, hour }) : J({ error: "save failed", detail: (await r.text()).slice(0, 200) }, 502);
  }
  if (action === "test") {
    // 지금 바로 미리보기 알림 (오늘 내용이 없어도 보냄)
    const d = await loadData(h);
    const msg = (d && digest(d)) || { title: "오늘 엮음", body: "밤 10시에 이렇게 알려드릴게요. 오늘은 아직 담은 게 없어요.", url: "./?tab=today" };
    const subs = await (await rest(`push_subs?code_hash=eq.${h}&select=endpoint,sub`)).json();
    const res = [];
    for (const s of subs) res.push(await sendTo(s, msg));
    return J({ msg, res });
  }
  return J({ error: "unknown action" }, 400);
}
