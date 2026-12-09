// supabase/functions/summarize/index.ts
// 배포: supabase secrets set OPENROUTER_API_KEY=sk-or-...  →  supabase functions deploy summarize
const OPENROUTER_KEY = (Deno.env.get("OPENROUTER_API_KEY") ?? "").trim();
const MODEL = Deno.env.get("SUMMARY_MODEL") ?? "google/gemini-3.1-flash-lite";

const SYSTEM = `너는 스크랩 정리 도우미다. 한국어 JSON만 출력한다.
{"title": "30자 이내 제목", "summary": "2~3문장 요약", "tags": ["최대 5개 명사 태그"]}
tags에는 뉴스, 맛집·여행, 레시피, 공부 중 맞는 카테고리 하나를 꼭 넣는다.
본문이 부족하면 URL과 메모로만 짧게 쓰고, 없는 사실은 지어내지 않는다.`;

function meta(html: string, prop: string): string {
  const re = new RegExp(
    `<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']*)["']`, "i");
  return html.match(re)?.[1] ?? "";
}

async function readPage(url: string) {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; YeokeumBot/0.1)" },
      signal: AbortSignal.timeout(6000),
    });
    const html = (await res.text()).slice(0, 300_000);
    const title = meta(html, "og:title") ||
      html.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1] || "";
    const desc = meta(html, "og:description") || meta(html, "description");
    const body = html
      .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .slice(0, 4000);
    return { title, desc, body };
  } catch {
    return { title: "", desc: "", body: "" };
  }
}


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
  const { url, note = "" } = await req.json();
  if (!url) return Response.json({ error: "url required" }, { status: 400 });

  const page = await readPage(url);
  const user = `URL: ${url}
메모: ${note}
페이지 제목: ${page.title}
설명: ${page.desc}
본문 일부: ${page.body}`;

  const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${OPENROUTER_KEY}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: MODEL,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SYSTEM },
        { role: "user", content: user },
      ],
    }),
  });
  if (!r.ok) return Response.json({ error: await r.text() }, { status: 502 });

  const content = (await r.json()).choices?.[0]?.message?.content ?? "{}";
  let out: { title?: string; summary?: string; tags?: unknown } = {};
  try { out = JSON.parse(content); } catch { /* 빈 결과로 처리 */ }

  return Response.json({
    title: out.title || page.title || null,
    summary: out.summary ?? "",
    tags: Array.isArray(out.tags) ? out.tags.slice(0, 5) : [],
  });
}));
