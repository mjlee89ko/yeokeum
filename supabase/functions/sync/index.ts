// supabase/functions/sync/index.ts
// 자동 동기화: 동의한 사람의 저장함을 "동기화 코드"로 보관/복구. 코드는 해시로만 저장해요.
// 테이블 sync_store(code_hash pk, data jsonb, updated_at) — RLS로 앱에서 직접 접근 불가, 이 함수만 접근.
const URL_ = Deno.env.get("SUPABASE_URL")!;
const SR = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CODE_RE = /^[A-Z2-9]{4}(-[A-Z2-9]{4}){3}$/;
const MAX = 4_000_000; // 약 4MB

async function hash(code: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("yeokeum:" + code));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
const rest = (path: string, init: RequestInit = {}) => fetch(`${URL_}/rest/v1/${path}`, {
  ...init,
  headers: { apikey: SR, Authorization: `Bearer ${SR}`, "Content-Type": "application/json", ...(init.headers || {}) },
});

// 웹앱(브라우저)에서 부를 수 있게 CORS 허용
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-yeokeum-code",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const cors = (h: (req: Request) => Promise<Response>) => async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  // 초대 코드: APP_PASSCODE 시크릿이 있으면 맞는 코드만 통과 (모르는 사람이 크레딧 쓰는 것 방지)
  const code = Deno.env.get("APP_PASSCODE");
  if (code && req.headers.get("x-yeokeum-code") !== code) {
    return Response.json({ error: "invite code required" }, { status: 401, headers: CORS });
  }
  let res: Response;
  try { res = await h(req); }
  catch (e) { return Response.json({ error: String(e) }, { status: 500, headers: CORS }); }
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(CORS)) out.headers.set(k, v);
  return out;
};

Deno.serve(cors(async (req) => {
  if (req.method !== "POST") return new Response("POST only", { status: 405 });
  const { action, code = "", data } = await req.json();
  const c = String(code).toUpperCase().trim();
  if (!CODE_RE.test(c)) return Response.json({ error: "bad code" }, { status: 400 });
  const h = await hash(c);

  if (action === "put") {
    const body = JSON.stringify({ code_hash: h, data, updated_at: new Date().toISOString() });
    if (body.length > MAX) return Response.json({ error: "too large" }, { status: 413 });
    const r = await rest("sync_store?on_conflict=code_hash", {
      method: "POST", body, headers: { Prefer: "resolution=merge-duplicates,return=minimal" },
    });
    if (!r.ok) return Response.json({ error: "save failed", detail: (await r.text()).slice(0, 200) }, { status: 502 });
    return Response.json({ ok: true, savedAt: new Date().toISOString() });
  }
  if (action === "get") {
    const r = await rest(`sync_store?code_hash=eq.${h}&select=data,updated_at`);
    const rows = await r.json();
    if (!rows.length) return Response.json({ error: "not found" }, { status: 404 });
    return Response.json({ data: rows[0].data, updatedAt: rows[0].updated_at });
  }
  if (action === "delete") {
    await rest(`sync_store?code_hash=eq.${h}`, { method: "DELETE" });
    return Response.json({ ok: true });
  }
  return Response.json({ error: "unknown action" }, { status: 400 });
}));
