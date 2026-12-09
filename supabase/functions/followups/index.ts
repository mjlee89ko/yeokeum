// supabase/functions/followups/index.ts
// supabase secrets set NAVER_CLIENT_ID=... NAVER_CLIENT_SECRET=...
// supabase functions deploy followups
const OR_KEY = (Deno.env.get("OPENROUTER_API_KEY") ?? "").trim();
const NAVER_ID = Deno.env.get("NAVER_CLIENT_ID") ?? "";
const NAVER_SECRET = Deno.env.get("NAVER_CLIENT_SECRET") ?? "";
const MODEL = Deno.env.get("FOLLOWUP_MODEL") ?? "google/gemini-3.7-flash";

type IssueReq = {
  key: string; title: string; summary: string;
  query?: string | null; since: string; known: string[];
};
type Article = { title: string; url: string; desc: string; publishedAt: string };

const clean = (s: string) => s
  .replace(/<[^>]+>/g, "")
  .replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'")
  .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

const iso = (d: Date) => d.toISOString().replace(/\.\d{3}Z$/, "Z"); // Swift .iso8601 호환

async function llm(system: string, user: string): Promise<any> {
  const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${OR_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: MODEL, temperature: 0,
      response_format: { type: "json_object" },
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
    }),
  });
  if (!r.ok) throw new Error(await r.text());
  const c = (await r.json()).choices?.[0]?.message?.content ?? "{}";
  try { return JSON.parse(c); } catch { return {}; }
}

async function makeQuery(i: IssueReq): Promise<string> {
  const o = await llm(
    `뉴스 검색어를 만든다. JSON {"query": "핵심 고유명사 2~4개를 공백으로"} 만 출력.`,
    `사건: ${i.title}\n${i.summary}`,
  );
  return String(o.query || i.title).slice(0, 60);
}

async function searchNaver(q: string): Promise<Article[]> {
  const u = `https://openapi.naver.com/v1/search/news.json?query=${encodeURIComponent(q)}&display=20&sort=date`;
  const r = await fetch(u, {
    headers: { "X-Naver-Client-Id": NAVER_ID, "X-Naver-Client-Secret": NAVER_SECRET },
  });
  if (!r.ok) return [];
  const j = await r.json();
  return (j.items ?? []).map((x: any) => ({
    title: clean(x.title),
    url: x.originallink || x.link,
    desc: clean(x.description),
    publishedAt: iso(new Date(x.pubDate)),
  }));
}

// 네이버 키가 없으면 Google 뉴스 RSS(무료, 키 없음, 개인용)로 찾는다
async function searchGoogleNews(q: string): Promise<Article[]> {
  const u = `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=ko&gl=KR&ceid=KR:ko`;
  try {
    const r = await fetch(u, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) return [];
    const xml = await r.text();
    const tag = (b: string, t: string) =>
      b.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`))?.[1]?.replace(/<!\[CDATA\[|\]\]>/g, "") ?? "";
    return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 20).map((m) => {
      const b = m[1];
      const src = clean(tag(b, "source"));
      return {
        title: clean(tag(b, "title")),
        url: clean(tag(b, "link")),
        desc: src,
        publishedAt: iso(new Date(tag(b, "pubDate") || Date.now())),
      };
    });
  } catch { return []; }
}

const searchNews = (q: string) => (NAVER_ID && NAVER_SECRET) ? searchNaver(q) : searchGoogleNews(q);

async function checkIssue(i: IssueReq) {
  const query = i.query || await makeQuery(i);
  const since = new Date(i.since).getTime();
  const known = new Set(i.known);
  const fresh = (await searchNews(query))
    .filter((a) => new Date(a.publishedAt).getTime() > since && !known.has(a.url))
    .slice(0, 10);
  if (!fresh.length) return { key: i.key, query, articles: [] };

  const list = fresh.map((a, n) => `${n}. ${a.title} — ${a.desc}`).join("\n");
  const o = await llm(
    `사건과 같은 사건의 후속 보도만 고른다. 같은 내용의 중복 기사는 하나만.
JSON {"picks": [{"i": 번호, "summary": "새로 알게 된 점 한 줄"}]} 만 출력. 없으면 빈 배열.`,
    `사건: ${i.title}\n${i.summary}\n\n후보 기사\n${list}`,
  );
  const picks = Array.isArray(o.picks) ? o.picks : [];
  const articles = picks
    .filter((p: any) => fresh[p.i])
    .map((p: any) => ({
      title: fresh[p.i].title,
      url: fresh[p.i].url,
      publishedAt: fresh[p.i].publishedAt,
      summary: p.summary || fresh[p.i].desc,
    }));
  return { key: i.key, query, articles };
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
  const { issues = [] } = await req.json() as { issues: IssueReq[] };
  const results = await Promise.all(
    issues.slice(0, 10).map((i) =>
      checkIssue(i).catch(() => ({ key: i.key, query: i.query ?? null, articles: [] }))
    ),
  );
  return Response.json({ results });
}));
