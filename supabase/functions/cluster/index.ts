// supabase/functions/cluster/index.ts
// 배포: supabase functions deploy cluster  (OPENROUTER_API_KEY는 summarize와 공유)
const OPENROUTER_KEY = (Deno.env.get("OPENROUTER_API_KEY") ?? "").trim();
const MODEL = Deno.env.get("CLUSTER_MODEL") ?? "google/gemini-3.7-flash";

const SYSTEM = `너는 사용자의 스크랩(뉴스·SNS 게시물·블로그·카페 글)을 '이야기 흐름'별로 묶는 편집자다. 한국어 JSON만 출력한다.
{"match": "기존 흐름 key 또는 null", "newTitle": "새 흐름일 때 20자 이내 이름, 아니면 null", "issueSummary": "이 스크랩까지 반영한 흐름 한 줄 요약", "reason": "왜 이 흐름에 이어지는지 25자 이내"}
- 같은 사건, 그 후속, 또는 같은 구체적 관심 흐름(예: '제주 겨울 여행 준비', '아이폰 18 루머')이면 match에 key.
- 출처(인스타·틱톡·X·카페·뉴스)는 상관없다. 내용으로만 판단한다.
- '경제'처럼 너무 넓은 주제만 같으면 null. 애매하면 null.`;

type Issue = { key: string; title: string; summary: string };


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
  const { item, issues = [] } = await req.json() as {
    item: { title: string; summary: string; tags: string[] };
    issues: Issue[];
  };
  if (!item?.title) return Response.json({ error: "item required" }, { status: 400 });

  const list = issues.length
    ? issues.map((i) => `- key=${i.key} | ${i.title} | ${i.summary}`).join("\n")
    : "(없음)";
  const user = `새 스크랩
제목: ${item.title}
요약: ${item.summary}
태그: ${item.tags.join(", ")}

기존 사건 목록
${list}`;

  const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${OPENROUTER_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: MODEL,
      temperature: 0,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: user },
      ],
    }),
  });
  if (!r.ok) return Response.json({ error: await r.text() }, { status: 502 });

  const content = (await r.json()).choices?.[0]?.message?.content ?? "{}";
  let out: { match?: string | null; newTitle?: string | null; issueSummary?: string } = {};
  try { out = JSON.parse(content); } catch { /* 새 사건으로 처리 */ }

  // 모델이 없는 key를 지어내면 새 사건으로
  const valid = issues.some((i) => i.key === out.match);
  return Response.json({
    match: valid ? out.match : null,
    newTitle: valid ? null : (out.newTitle || item.title.slice(0, 20)),
    issueSummary: out.issueSummary || item.summary,
    reason: String((out as any).reason || "").slice(0, 40),
  });
}));
