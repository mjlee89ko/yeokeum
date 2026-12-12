// supabase/functions/ask/index.ts
// 타임라인에서 정보를 눌렀을 때: 이 글 요약 + 이 흐름 요약(brief), 그리고 AI 묻기(ask)
// 이 글과 같은 흐름에 엮인 글만 근거로 답한다.
const OPENROUTER_KEY = (Deno.env.get("OPENROUTER_API_KEY") ?? "").trim();
const MODEL = Deno.env.get("ASK_MODEL") ?? "google/gemini-3.7-flash";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-yeokeum-code",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const cors = (h: (req: Request) => Promise<Response>) => async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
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

function meta(html: string, prop: string): string {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']*)["']`, "i");
  return html.match(re)?.[1] ?? "";
}
// 구글 뉴스 RSS 링크(news.google.com/rss/articles/...)는 진짜 기사 주소로 풀어서 읽는다
async function realUrl(url: string) {
  const m = url.match(/news\.google\.com\/(?:rss\/)?articles\/([^?/#]+)/);
  if (!m) return url;
  try {
    const id = m[1];
    const h = await (await fetch(`https://news.google.com/rss/articles/${id}?hl=ko&gl=KR&ceid=KR:ko`, {
      headers: { "User-Agent": "Mozilla/5.0" }, signal: AbortSignal.timeout(2500) })).text();
    const ts = h.match(/data-n-a-ts="(\d+)"/)?.[1], sg = h.match(/data-n-a-sg="([^"]+)"/)?.[1];
    if (!ts || !sg) return url;
    const inner = ["garturlreq", [["X", "X", ["X", "X"], null, null, 1, 1, "US:en", null, 1, null, null, null, null, null, 0, 1], "X", "X", 1, [1, 1, 1], 1, 1, null, 0, 0, null, 0], id, Number(ts), sg];
    const body = new URLSearchParams({ "f.req": JSON.stringify([[["Fbv4je", JSON.stringify(inner), null, "generic"]]]) });
    const t = await (await fetch("https://news.google.com/_/DotsSplashUi/data/batchexecute", {
      method: "POST", body, signal: AbortSignal.timeout(2500),
      headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8", "User-Agent": "Mozilla/5.0" } })).text();
    return t.match(/garturlres\\",\\"(https?:[^"\\]+)/)?.[1] ?? url;
  } catch { return url; }
}
// 구글이 클라우드 IP를 막아(429) 링크를 못 풀 때: 기사 제목으로 웹 검색해 진짜 주소와 본문 발췌를 받음 (결과 1개, 약 $0.005)
async function findArticle(title: string) {
  try {
    const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST", signal: AbortSignal.timeout(8000),
      headers: { Authorization: `Bearer ${OPENROUTER_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: MODEL, max_tokens: 5, reasoning: { effort: "minimal" },
        plugins: [{ id: "web", max_results: 1 }], messages: [{ role: "user", content: title }] }),
    });
    const a = (await r.json()).choices?.[0]?.message?.annotations?.[0]?.url_citation;
    return a?.url ? { url: String(a.url), text: String(a.content ?? "").replace(/\s+/g, " ").slice(0, 6000) } : null;
  } catch { return null; }
}
async function readPage(url: string) {
  try {
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; YeokeumBot/0.1)" },
      signal: AbortSignal.timeout(3000), redirect: "follow",
    });
    const html = (await res.text()).slice(0, 400_000);
    const desc = meta(html, "og:description") || meta(html, "description");
    const main = html.match(/<article[\s\S]*?<\/article>/i)?.[0] ?? html;
    const body = main.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<nav[\s\S]*?<\/nav>|<header[\s\S]*?<\/header>|<footer[\s\S]*?<\/footer>/gi, " ")
      .replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&[a-z]+;/g, " ").replace(/\s+/g, " ").slice(0, 6000);
    return `${desc}\n${body}`.trim();
  } catch { return ""; }
}

type Doc = { title: string; summary?: string; kind: string; date: string };
const KIND: Record<string, string> = { mine: "내가 담음", follow: "후속", related: "관련" };
const clip = (s = "", n = 300) => String(s).slice(0, n);

function context(target: Doc & { url?: string; points?: string[] }, flow: Doc[], issue: string, page: string) {
  const list = flow.slice(0, 20).map((d, i) =>
    `[${i + 1}] ${d.date} · ${KIND[d.kind] ?? d.kind} · ${clip(d.title, 90)} — ${clip(d.summary, 200)}`).join("\n");
  return `이야기 흐름: ${issue}
[0] 지금 보는 글: ${target.date} · ${KIND[target.kind] ?? target.kind} · ${target.title}
요약: ${clip(target.summary, 300)}${target.points?.length ? `\n핵심: ${target.points.map((p: string) => clip(p, 60)).join(" / ")}` : ""}
${page ? `본문 일부: ${page}` : ""}

같은 흐름의 다른 글:
${list || "(없음)"}`;
}

let WEBENG = "", FORCEWEB = false;
let EFFORT = "minimal";   // 생각 단계를 최소로: 답이 2배 빨라짐 (6s→2s, 2026-12-10 측정)
async function llm(system: string, user: string, history: { role: string; content: string }[] = []) {
  const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${OPENROUTER_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: MODEL, provider: { sort: "latency" }, response_format: { type: "json_object" }, max_tokens: 600,
      ...(EFFORT ? { reasoning: { effort: EFFORT } } : {}),
      messages: [{ role: "system", content: system }, { role: "user", content: user }, ...history],
    }),
  });
  if (!r.ok) throw new Error(`openrouter ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const c = (await r.json()).choices?.[0]?.message?.content ?? "{}";
  try { return JSON.parse(c.replace(/^```(json)?|```$/g, "").trim()); } catch { return {}; }
}

const BRIEF = `너는 뉴스 스크랩 앱 '엮음'의 정리 도우미다. 한국어 JSON만 출력한다.
{"points":["이 글에서 독자가 알아야 할 실제 정보 3~5개"],
 "context":"같은 흐름의 글들을 날짜순으로 엮은 2~3문장 해요체 요약. 'MM/DD 사건 → MM/DD 사건' 식 흐름을 살린다",
 "chips":["points에 아직 없는, 이 글에 대해 더 물어볼 만한 짧은 질문 3개, 각 12자 이내, 반말 의문형"]}
points 규칙 (가장 중요):
- 원문을 안 열어도 되게, 본문의 구체적 내용 자체를 쓴다: 숫자·금액·나이·기간·조건·날짜·대상·방법·누가 무엇을.
- 좋은 예: "만 19~34세 무주택, 연소득 5천만원 이하", "월 2만~100만원 납입, 최대 4.5% 금리", "이자소득 500만원까지 비과세(2년 유지)"
- 나쁜 예(금지): "가입 조건 정리", "전환 절차 안내", "혜택 제공 내용"처럼 무엇이 있다고만 말하는 목차식 문장. "~정리/~안내/~소개/~내용/~설명"으로 끝내지 않는다.
- 각 45자 이내, 명사형 끝맺음, 가장 쓸모 있는 것부터.
- 본문에 있는 사실만 쓴다. 본문을 못 읽어 구체적 정보가 없으면 아는 사실만 1~2개 쓰고 지어내지 않는다.`;

const STYLE = `문장은 짧고 명확하게 쓴다. 한 문장 40자 안팎, 군더더기·인사말·반복 금지. 모든 문장은 ~해요/~예요/~어요 해요체(~습니다 금지).`;
const ASK_STREAM = `너는 뉴스 스크랩 앱 '엮음'의 질문 도우미다. ${STYLE}
아래 글들만 보고 질문에 완전히 답할 수 있으면 2~4문장으로 답한다. 글에 무엇이 없다는 말은 쓰지 않는다.
글에 답이 없거나 일부만 있으면, 다른 말 없이 첫 줄에 정확히 <<SEARCH>> 만 쓰고 끝낸다.
답했으면 다음 줄에 <<META>> 를 쓰고 JSON 한 줄만 쓴다:
{"sources":[근거로 쓴 글 번호들, 0=지금 보는 글],"memo":"메모용 한 줄 30자 이내 명사형","chips":["이어서 물어볼 짧은 질문 2개, 12자 이내"]}
확정되지 않은 것은 확정처럼 말하지 않는다. 투자·법률 조언처럼 단정하지 않는다.`;
// 글에 없을 때: 글 내용 먼저, 모자란 부분은 웹 검색으로 채워서 일반 AI처럼 답
const ASK_WEB = `너는 뉴스 스크랩 앱 '엮음'의 질문 도우미다. ${STYLE}
1순위: 아래 담긴 글에 있는 내용. 2순위: 웹 검색 결과. 담긴 글 내용이 있으면 먼저 쓰고, 모자란 부분만 검색 결과로 채운다.
검색 결과로 쓰는 부분은 바로 앞에 "원글 외부 정보입니다." 한 줄만 두고 이어서 쓴다. 그 뒤에 "~에 따르면"을 붙이지 않는다. 담긴 글 내용이 하나도 없으면 답 첫 줄이 "원글 외부 정보입니다."다.
"담긴 글에는 ~ 나와 있지 않아요", "글에 없어서 찾아봤어요"처럼 글에 무엇이 없다는 말은 절대 쓰지 않는다. 바로 정보만 쓴다.
2~5문장. 검색해도 모르면 모른다고 짧게 말한다.
답 다음 줄에 <<META>> 를 쓰고 JSON 한 줄만 쓴다:
{"sources":[근거로 쓴 담긴 글 번호들],"links":[{"title":"출처 제목 20자 이내","url":"출처 주소"}],"memo":"메모용 한 줄 30자 이내 명사형","chips":["이어서 물어볼 짧은 질문 2개, 12자 이내"]}
links는 최대 3개. 확정되지 않은 것은 확정처럼 말하지 않는다. 투자·법률 조언처럼 단정하지 않는다.`;
const ASK = `너는 뉴스 스크랩 앱 '엮음'의 질문 도우미다. 한국어 JSON만 출력한다.
{"answer":"2~4문장. 모든 문장을 ~해요/~예요/~어요로 끝맺는 해요체 (~습니다 금지)", "sources":[근거로 쓴 글 번호들, 0=지금 보는 글],
 "memo":"이 답을 메모로 남길 때 쓸 한 줄, 30자 이내, 명사형. 글에 답이 없었으면 '확인 필요: 질문 요지'", "chips":["이어서 물어볼 짧은 질문 2개, 12자 이내"]}
규칙: 질문에 바로 답하고 군더더기 없이, 문장은 짧게 쓴다. 아래 글들에 있는 내용으로만 답한다. 글에 없으면 짐작하지 말고 "원글에 없는 내용이에요." 한 문장만 쓴다.
확정되지 않은 것은 확정처럼 말하지 않는다. 투자·법률 조언처럼 단정하지 않는다.`;

Deno.serve(cors(async (req) => {
  if (req.method !== "POST") return new Response("POST only", { status: 405 });
  const _b = await req.clone().json();
  if (_b.ping) return Response.json({ ok: true });   // 예열(콜드 스타트 방지)용 WEBENG = _b.webEngine || Deno.env.get("WEB_ENGINE") || "";
  if (_b.webOnly) FORCEWEB = true; else FORCEWEB = false;
  const { mode = "brief", target, flow = [], issue = "", question = "", history = []} = await req.json();
  if (!target?.title) return Response.json({ error: "target required" }, { status: 400 });
  // 원문은 처음 요약(brief) 때만 읽는다. 질문 땐 요약·핵심만 써서 바로 답 시작
  // 요약이 이미 있으면 원문 안 읽음(저장할 때 이미 읽었어요) → 1~2초 절약
  // 후속·관련 글은 요약이 RSS 한 줄뿐이라 brief 땐 항상 원문을 읽는다(구글 뉴스 링크는 진짜 주소로 풀어서)
  const needPage = mode === "brief" && target.url && (target.kind !== "mine" || !(target.summary && target.summary.length > 40));
  let resolved = needPage ? await realUrl(target.url) : "";
  let page = needPage && !/news\.google\.com/.test(resolved) ? await readPage(resolved) : "";
  if (needPage && page.length < 400) {
    const hit = await findArticle(target.title);
    if (hit) { resolved = hit.url; page = hit.text.length > 400 ? hit.text : (await readPage(hit.url)) || hit.text; }
  }
  const ctx = context(target, flow, issue, page);

  if (mode === "ask_stream") {
    if (!question) return Response.json({ error: "question required" }, { status: 400 });
    const past = (history as { q: string; a: string }[]).slice(-4).flatMap((h) => [
      { role: "user", content: `질문: ${clip(h.q, 200)}` },
      { role: "assistant", content: clip(h.a, 600) },
    ]);
    const msgs = (sys: string) => [{ role: "system", content: sys }, { role: "user", content: ctx }, ...past,
      { role: "user", content: `질문: ${clip(question, 300)}` }];
    const open = (sys: string, web = false, signal?: AbortSignal) => fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST", signal,
      headers: { Authorization: `Bearer ${OPENROUTER_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: MODEL, provider: { sort: "latency" }, stream: true, max_tokens: 900, reasoning: { effort: EFFORT },
        // 웹 검색은 글에 답이 없을 때만 (결과 3개, 질문당 약 $0.01)
        ...(web ? { plugins: [{ id: "web", max_results: 3, ...(WEBENG ? { engine: WEBENG } : {}) }] } : {}),
        messages: msgs(sys),
      }),
    });
    async function* pieces(r: Response) {
      const rd = r.body!.getReader(), dec = new TextDecoder(); let buf = "";
      while (true) {
        const { done, value } = await rd.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        const lines = buf.split("\n"); buf = lines.pop() ?? "";
        for (const ln of lines) {
          if (!ln.startsWith("data: ") || ln.includes("[DONE]")) continue;
          try { const d = JSON.parse(ln.slice(6)).choices?.[0]?.delta?.content; if (d) yield d as string; } catch { /* 주석 줄 */ }
        }
      }
    }
    if (FORCEWEB) { const rw = await open(ASK_WEB, true); return new Response(rw.body, { headers: { "Content-Type": "text/plain" } }); }
    // 속도: 글로 답할지 판단하는 동안 웹 검색도 동시에 시작 (글로 답하면 검색은 취소). 질문당 약 $0.012 (그녀 결정 2026-12-10)
    const webAbort = new AbortController();
    const webP = open(ASK_WEB, true, webAbort.signal).catch(() => null);
    const r1 = await open(ASK_STREAM);
    if (!r1.ok || !r1.body) return Response.json({ error: `openrouter ${r1.status}` }, { status: 502 });
    const enc = new TextEncoder();
    const stream = new ReadableStream({
      async start(ctrl) {
        // 1단계: 담긴 글로 답. 첫머리가 <<SEARCH>>면 2단계(웹 검색)
        let head = "", decided = false, search = false;
        for await (const p of pieces(r1)) {
          if (decided) { ctrl.enqueue(enc.encode(p)); continue; }
          head += p;
          const t = head.trimStart();
          if (t.length >= 10 || !"<<SEARCH>>".startsWith(t)) {
            decided = true; search = t.startsWith("<<SEARCH>>");
            if (search) break;
            webAbort.abort();
            ctrl.enqueue(enc.encode(head));
          }
        }
        if (!decided) { if (head.trimStart().startsWith("<<SEARCH")) search = true; else { webAbort.abort(); if (head) ctrl.enqueue(enc.encode(head)); } }
        if (search) {
          const r2 = await webP;
          if (r2 && r2.ok && r2.body) { for await (const p of pieces(r2)) ctrl.enqueue(enc.encode(p)); }
          else ctrl.enqueue(enc.encode("검색을 못 했어요. 잠시 뒤 다시 물어봐 주세요."));
        }
        ctrl.close();
      },
    });
    return new Response(stream, { headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-cache" } });
  }
  if (mode === "ask") {
    if (!question) return Response.json({ error: "question required" }, { status: 400 });
    const past = (history as { q: string; a: string }[]).slice(-4).flatMap((h) => [
      { role: "user", content: `질문: ${clip(h.q, 200)}` },
      { role: "assistant", content: JSON.stringify({ answer: clip(h.a, 600) }) },
    ]);
    const out = await llm(ASK, ctx, [...past, { role: "user", content: `질문: ${clip(question, 300)}` }]);
    const n = Math.min(flow.length, 20);
    return Response.json({
      answer: String(out.answer ?? "").trim() || "답을 만들지 못했어요.",
      sources: (Array.isArray(out.sources) ? out.sources : []).map(Number).filter((i) => i >= 0 && i <= n).slice(0, 3),
      memo: clip(out.memo ?? "", 60),
      chips: (Array.isArray(out.chips) ? out.chips : []).map(String).slice(0, 2),
    });
  }

  const out = await llm(BRIEF, ctx);
  return Response.json({
    points: (Array.isArray(out.points) ? out.points : []).map(String).slice(0, 5),
    url: resolved && resolved !== target.url ? resolved : undefined,
    context: String(out.context ?? ""),
    chips: (Array.isArray(out.chips) ? out.chips : []).map(String).slice(0, 3),
  });
}));
