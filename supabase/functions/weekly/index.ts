// supabase/functions/weekly/index.ts
// supabase functions deploy weekly
const OR_KEY = (Deno.env.get("OPENROUTER_API_KEY") ?? "").trim();
const MODEL = Deno.env.get("WEEKLY_MODEL") ?? "google/gemini-3.1-flash-lite";

const SYSTEM = `너는 개인 주간 매거진 편집자다. 해요체, 한국어 JSON만 출력한다.
{
 "issues": [{"key": "사건 key", "blurb": "이번 주에 무엇이 바뀌었는지 1~2문장"}],
 "revisit": [{"url": "원래 url", "line": "다시 볼 이유나 핵심 한 줄 (25자 이내)"}],
 "script": "음성 브리핑 원고"
}
script는 인사 → 사건별 변화 → 담아두고 안 본 것 → 짧은 마무리 순서, 귀로 듣기 쉽게.
분량은 사건 하나당 300~500자, 전체 2400자(약 8분)를 넘지 않는다.
주어진 내용에 없는 사실은 말하지 않는다. URL은 읽지 않는다.`;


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
  const { issues = [], revisit = [] } = await req.json();

  const user = `이번 주 사건
${issues.map((i: any) =>
    `- key=${i.key} | ${i.title} | ${i.summary}\n  새 소식: ${i.updates.join(" / ") || "없음"}`).join("\n") || "(없음)"}

담아두고 안 본 것
${revisit.map((r: any) =>
    `- url=${r.url} | ${r.title} | ${r.summary} | ${r.tags.join(",")}`).join("\n") || "(없음)"}`;

  const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${OR_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: MODEL,
      response_format: { type: "json_object" },
      messages: [{ role: "system", content: SYSTEM }, { role: "user", content: user }],
    }),
  });
  if (!r.ok) return Response.json({ error: await r.text() }, { status: 502 });

  const c = (await r.json()).choices?.[0]?.message?.content ?? "{}";
  let out: any = {};
  try { out = JSON.parse(c); } catch { /* 빈 매거진 */ }

  const keys = new Set(issues.map((i: any) => i.key));
  const urls = new Set(revisit.map((r: any) => r.url));
  return Response.json({
    issues: (out.issues ?? []).filter((i: any) => keys.has(i.key)),
    revisit: (out.revisit ?? []).filter((r: any) => urls.has(r.url)),
    script: out.script ?? "",
  });
}));
