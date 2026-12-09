// supabase/functions/tts/index.ts
// 매거진 대본을 자연스러운 한국어 음성(wav)으로 바꿔요. OpenRouter /audio/speech 사용.
// 모델: google/gemini-3.8-flash-tts (한국어 지원, 말투 지시 가능, 오디오 1분 약 $0.0135)
const OPENROUTER_KEY = (Deno.env.get("OPENROUTER_API_KEY") ?? "").trim();
const MODEL = Deno.env.get("TTS_MODEL") ?? "google/gemini-3.8-flash-tts";
const VOICES = ["Sulafat", "Achird", "Kore", "Aoede", "Charon"];
const STYLE = "주간 매거진을 소개하는 라디오 진행자처럼, 차분하고 따뜻하게, 자연스러운 표준 한국어 억양으로 또박또박 읽어 주세요. 문장 사이는 살짝 쉬어 주세요.";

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
  const { text = "", voice = "Sulafat" } = await req.json();
  const input = String(text).trim().slice(0, 1500);
  if (!input) return Response.json({ error: "text required" }, { status: 400 });
  const r = await fetch("https://openrouter.ai/api/v1/audio/speech", {
    method: "POST",
    headers: { Authorization: `Bearer ${OPENROUTER_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: MODEL,
      input,
      voice: VOICES.includes(voice) ? voice : "Sulafat",
      instructions: STYLE,
      response_format: "wav",
    }),
  });
  if (!r.ok) return Response.json({ error: "tts failed", status: r.status, detail: (await r.text()).slice(0, 300) }, { status: 502 });
  return new Response(r.body, { headers: { "Content-Type": "audio/wav", "Cache-Control": "no-store" } });
}));
