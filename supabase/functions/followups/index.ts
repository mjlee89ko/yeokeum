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
  mine?: string[];   // 내가 담은 것 제목 (맥락)
};
type Taste = { tags?: string[]; sources?: string[]; curious?: string[]; avoid?: string[] };
const clip = (t: string, n: number) => (t.length > n ? t.slice(0, n) + "…" : t);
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
      model: MODEL, temperature: 0, provider: { sort: "latency" }, reasoning: { effort: "minimal" },
      response_format: { type: "json_object" },
      messages: [{ role: "system", content: system }, { role: "user", content: user }],
    }),
  });
  if (!r.ok) throw new Error(await r.text());
  const c = (await r.json()).choices?.[0]?.message?.content ?? "{}";
  try { return JSON.parse(c); } catch { return {}; }
}

// 매번 새로: 같은 사건용 1~2개 + 관심사로 넓힌 1개
async function makeQueries(i: IssueReq): Promise<{ follow: string[]; related: string }> {
  const o = await llm(
    `뉴스 검색어를 만든다. JSON {"follow": ["같은 사건 후속을 찾을 검색어(핵심 고유명사 2~4개)", "다른 표현 1개"], "related": "이 흐름에서 한 걸음 넓힌 관심사 검색어(2~3단어)"} 만 출력.`,
    `흐름: ${i.title}\n${i.summary}\n내가 담은 것: ${(i.mine || []).slice(0, 5).join(" / ")}`,
  );
  const follow = (Array.isArray(o.follow) ? o.follow : [i.title]).map((s: any) => String(s).slice(0, 60)).filter(Boolean).slice(0, 2);
  return { follow: follow.length ? follow : [i.title], related: String(o.related || "").slice(0, 40) };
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
  const u = `https://news.google.com/rss/search?q=${encodeURIComponent(q + " when:14d")}&hl=ko&gl=KR&ceid=KR:ko`;
  try {
    const r = await fetch(u, { signal: AbortSignal.timeout(3000) });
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

// Bing 뉴스 RSS: 진짜 기사 주소 + 본문 앞부분을 줌, 빠름(~0.3s). 구글 뉴스는 서버 IP를 429로 막음(2026-12-12 확인)
async function searchBingNews(q: string): Promise<Article[]> {
  const u = `https://www.bing.com/news/search?q=${encodeURIComponent(q)}&format=rss&setlang=ko&cc=KR&qft=sortbydate%3d%221%22`;
  try {
    const r = await fetch(u, { signal: AbortSignal.timeout(4000), headers: { "User-Agent": "Mozilla/5.0" } });
    if (!r.ok) return [];
    const xml = await r.text();
    const tag = (b: string, t: string) =>
      b.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`))?.[1]?.replace(/<!\[CDATA\[|\]\]>/g, "") ?? "";
    return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 20).map((m) => {
      const b = m[1];
      const link = clean(tag(b, "link"));
      let url = link;
      try { url = new URL(link).searchParams.get("url") || link; } catch { /* 그대로 */ }
      const src = clean(tag(b, "News:Source"));
      return {
        title: clean(tag(b, "title")) + (src ? ` - ${src}` : ""),
        url,
        desc: clean(tag(b, "description")).slice(0, 300),
        publishedAt: iso(new Date(tag(b, "pubDate") || Date.now())),
      };
    }).filter((a) => a.title && /^https?:/.test(a.url));
  } catch { return []; }
}

const searchNews = async (q: string) => {
  if (NAVER_ID && NAVER_SECRET) return searchNaver(q);
  const b = await searchBingNews(q);
  return b.length ? b : searchGoogleNews(q);
};

const norm = (t: string) => t.replace(/\s*-\s*[^-]+$/, "").replace(/[^가-힣a-zA-Z0-9]/g, "").slice(0, 18);

// fast(즉시 따라가기): 검색어 LLM 생략 → 저장된 검색어·제목으로 바로 검색 (LLM 1번만)
function quickQueries(i: IssueReq): { follow: string[]; related: string } {
  const t = (i.title || "").replace(/(정리|안내|총정리|모음|내용)$/g, "").trim();
  const follow = [...new Set([i.query, t].filter(Boolean) as string[])].slice(0, 2);
  return { follow: follow.length ? follow : [i.title], related: "" };
}

async function checkIssue(i: IssueReq, taste: Taste, fast = false) {
  const q = fast ? quickQueries(i) : await makeQueries(i);
  const since = new Date(i.since).getTime();
  const weekAgo = Date.now() - 7 * 86400000;
  const known = new Set(i.known);
  const [f1, f2, rel] = await Promise.all([
    searchNews(q.follow[0]), q.follow[1] ? searchNews(q.follow[1]) : Promise.resolve([]),
    q.related ? searchNews(q.related) : Promise.resolve([]),
  ]);
  // 대중성: 비슷한 제목이 몇 번 나왔는지(여러 언론이 다룸)
  const all = [...f1, ...f2, ...rel];
  const count = new Map<string, number>();
  for (const a of all) count.set(norm(a.title), (count.get(norm(a.title)) || 0) + 1);
  const seen = new Set<string>();
  const cands: (Article & { outlets: number })[] = [];
  for (const a of all) {
    const k = norm(a.title), t = new Date(a.publishedAt).getTime();
    if (seen.has(k) || known.has(a.url) || t < Math.min(since, weekAgo)) continue;
    seen.add(k); cands.push({ ...a, outlets: count.get(k) || 1 });
    if (cands.length >= 18) break;
  }
  if (!cands.length) return { key: i.key, query: q.follow[0], articles: [] };

  const list = cands.map((a, n) => `${n}. ${a.title} — ${a.desc}`).join("\n");
  const o = await llm(
    `사용자가 모으는 '흐름'과 이어지는 새 정보를 고른다.
kind: "follow" = 같은 사건의 후속, "related" = 같은 사건은 아니지만 이 관심 흐름에 이어지는 새 소식.
taste: 사용자 취향(자주 담고 묻고 메모한 태그·출처, 요즘 궁금해한 질문)과 얼마나 맞는지 0~100. 덜 관심 있는 주제면 낮게. 궁금해한 질문에 답이 되는 글이면 높게.
중복·광고·무관한 건 빼고, follow 최대 4개, related 최대 3개. summary는 짧게.
JSON {"picks": [{"i": 번호, "kind": "follow|related", "summary": "새로 알게 된 점 한 줄", "reason": "왜 이어지는지 20자 이내", "taste": 0~100}]} 만 출력. 없으면 빈 배열.`,
    `흐름: ${i.title}\n${i.summary}\n내가 담은 것: ${(i.mine || []).slice(0, 5).join(" / ")}
사용자 취향 태그: ${(taste.tags || []).join(", ") || "모름"}
자주 담는 출처: ${(taste.sources || []).join(", ") || "모름"}
요즘 궁금해한 질문: ${(taste.curious || []).map((q) => clip(String(q), 60)).join(" / ") || "없음"}
덜 관심 있는 주제: ${(taste.avoid || []).join(", ") || "없음"}

후보\n${list}`,
  );
  const picks = Array.isArray(o.picks) ? o.picks : [];
  const articles = picks
    .filter((p: any) => cands[p.i] && (p.kind === "related" || new Date(cands[p.i].publishedAt).getTime() > since))
    .map((p: any) => ({
      title: cands[p.i].title, url: cands[p.i].url, publishedAt: cands[p.i].publishedAt,
      summary: p.summary || cands[p.i].desc,
      kind: p.kind === "related" ? "related" : "follow",
      reason: String(p.reason || "").slice(0, 30),
      taste: Math.max(0, Math.min(100, Number(p.taste) || 0)),
      outlets: cands[p.i].outlets,
    }))
    // 우선순위: 취향 유사도 먼저, 대중성(여러 언론)은 동점일 때만
    .sort((a: any, b: any) => b.taste - a.taste || b.outlets - a.outlets);
  return { key: i.key, query: q.follow[0], articles };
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
  const { issues = [], taste = {}, fast = false } = await req.json() as { issues: IssueReq[]; taste?: Taste; fast?: boolean };
  const results = await Promise.all(
    issues.slice(0, 10).map((i) =>
      checkIssue(i, taste, fast).catch(() => ({ key: i.key, query: i.query ?? null, articles: [] }))
    ),
  );
  return Response.json({ results });
}));
