// 엮음 웹앱 (PWA) — 저장함 · 이슈 타임라인 · 주간 매거진
// 데이터는 이 기기 브라우저(localStorage)에만 저장돼요.
"use strict";

const CFG = window.YEOKEUM_CONFIG || {};
const DAY = 86400000;
const $ = (s) => document.querySelector(s);
const esc = (s = "") => String(s).replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random()));

// ---------- 저장소 ----------
const KEY = "yeokeum.v1";
const db = Object.assign({ items: [], issues: [], magazines: [] },
  JSON.parse(localStorage.getItem(KEY) || "{}"));
const save = () => { localStorage.setItem(KEY, JSON.stringify(db)); syncSoon(); };

// ---------- 유틸 ----------
function extractURL(text = "") {
  const m = String(text).match(/https?:\/\/[^\s<>"']+/i);
  return m ? m[0].replace(/[),.]+$/, "") : null;
}
function safeURL(s) {
  try { const u = new URL(s); return /^https?:$/.test(u.protocol) ? u.href : null; }
  catch { return null; }
}
function sourceOf(url) {
  let h = "";
  try { h = new URL(url).hostname.replace(/^www\.|^m\./, ""); } catch { return "웹"; }
  const map = [
    [/instagram\.com$/, "인스타"], [/(^|\.)x\.com$|twitter\.com$/, "X"],
    [/threads\.(net|com)$/, "스레드"], [/youtube\.com$|youtu\.be$/, "유튜브"],
    [/blog\.naver\.com$/, "네이버 블로그"], [/news\.naver\.com$|n\.news\.naver\.com$/, "네이버 뉴스"],
    [/cafe\.naver\.com$/, "네이버 카페"], [/cafe\.daum\.net$/, "다음 카페"], [/band\.us$/, "밴드"],
    [/brunch\.co\.kr$/, "브런치"], [/story\.kakao\.com$/, "카카오스토리"], [/linkedin\.com$/, "링크드인"],
    [/daum\.net$/, "다음"], [/tiktok\.com$/, "틱톡"], [/facebook\.com$/, "페이스북"],
  ];
  for (const [re, name] of map) if (re.test(h)) return name;
  return h || "웹";
}
function hostOf(url) { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; } }
function ago(t) {
  const d = Date.now() - new Date(t).getTime();
  if (d < 3600000) return `${Math.max(1, Math.round(d / 60000))}분 전`;
  if (d < DAY) return `${Math.round(d / 3600000)}시간 전`;
  if (d < 7 * DAY) return `${Math.round(d / DAY)}일 전`;
  const x = new Date(t); return `${x.getMonth() + 1}월 ${x.getDate()}일`;
}
function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.h); toast.h = setTimeout(() => (t.hidden = true), 2200);
}
// ISO 주 시작(월 00:00, 기기 시간대)
function weekStart(d = new Date()) {
  const x = new Date(d); x.setHours(0, 0, 0, 0);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}
const publishAt = () => new Date(weekStart().getTime() + 6 * DAY + 9 * 3600000); // 일 09:00

// ---------- AI (Supabase Edge Functions) ----------
const aiReady = () => CFG.SUPABASE_URL && !CFG.SUPABASE_URL.includes("YOUR_PROJECT");
async function callFn(name, body) {
  if (!aiReady()) throw new Error("config.js 설정 필요");
  const r = await fetch(`${CFG.SUPABASE_URL}/functions/v1/${name}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${CFG.SUPABASE_ANON_KEY}`,
      apikey: CFG.SUPABASE_ANON_KEY,
      "x-yeokeum-code": localStorage.getItem("yeokeum.code") || "",
    },
    body: JSON.stringify(body),
  });
  if (r.status === 401) {
    const c = prompt("초대 코드를 입력해 주세요");
    if (c) { localStorage.setItem("yeokeum.code", c.trim()); return callFn(name, body); }
    throw new Error("초대 코드 필요");
  }
  if (!r.ok) throw new Error(`${name} ${r.status}`);
  return r.json();
}

// ---------- 담기 ----------
function addItem(url, note = "", title = "") {
  const clean = safeURL(url);
  if (!clean) { toast("링크를 못 찾았어요"); return null; }
  const dup = db.items.find((i) => i.url === clean);
  if (dup) { if (note) dup.note = note; save(); toast("이미 담겨 있어요"); return dup; }
  const item = {
    id: uid(), url: clean, note, title: title || hostOf(clean), summary: null, tags: [],
    source: sourceOf(clean), createdAt: new Date().toISOString(), openedAt: null,
    issueKey: null, clustered: false,
  };
  db.items.unshift(item); save();
  return item;
}
function openSheet({ url = "", title = "" } = {}) {
  const sheet = $("#sheet"), u = $("#sheetUrl"), pv = $("#sheetPreview");
  $("#sheetNote").value = "";
  if (url) {
    u.hidden = true; u.value = url; pv.hidden = false;
    pv.innerHTML = `<div class="h">${esc(title || hostOf(url))}</div>
      <div class="c">${esc(sourceOf(url))} · ${esc(hostOf(url))}</div>`;
  } else {
    u.hidden = false; u.value = ""; pv.hidden = true;
  }
  sheet.hidden = false;
  sheet.dataset.title = title;
}
function closeSheet() { $("#sheet").hidden = true; }
$("#sheetSave").onclick = () => {
  const url = extractURL($("#sheetUrl").value) || $("#sheetUrl").value.trim();
  const it = addItem(url, $("#sheetNote").value.trim(), $("#sheet").dataset.title || "");
  if (!it) return;
  closeSheet(); toast("담았어요"); go("library"); enrich();
};
$("#sheetCancel").onclick = closeSheet;
$("#sheet").onclick = (e) => { if (e.target.id === "sheet") closeSheet(); };

// 공유 시트(안드로이드) 또는 아이폰 단축어로 열린 경우: /?url=...&text=...&title=...
function handleShareParams() {
  const p = new URLSearchParams(location.search);
  if (![...p.keys()].length) return;
  const url = safeURL(p.get("url") || "") || extractURL(p.get("text") || "") || extractURL(p.get("title") || "");
  history.replaceState(null, "", location.pathname);
  if (url) {
    // 제목이 없으면 공유된 글에서 링크를 뺀 나머지를 제목으로
    let title = (p.get("title") || "").trim();
    if (!title || /^https?:/.test(title)) title = (p.get("text") || "").replace(/https?:\/\/\S+/g, "").trim();
    openSheet({ url, title: title.slice(0, 60) });
  }
}

// ---------- AI 파이프라인 ----------
let busy = false;
async function enrich() {
  if (busy || !aiReady() || !navigator.onLine) return;
  busy = true;
  try {
    // 1) 요약·태그
    for (const it of db.items.filter((i) => i.summary == null).slice(0, 8)) {
      try {
        const r = await callFn("summarize", { url: it.url, note: it.note });
        it.title = r.title || it.title; it.summary = r.summary || ""; it.tags = r.tags || [];
        save(); render();
      } catch (e) { console.warn(e); break; }
    }
    // 2) 이야기 흐름 묶기 (출처 상관없이 전부)
    for (const it of db.items.filter((i) => !i.clustered && i.summary != null).slice(0, 12)) {
      try {
        const r = await callFn("cluster", {
          item: { title: it.title, summary: it.summary, tags: it.tags },
          issues: db.issues.map(({ key, title, summary }) => ({ key, title, summary })),
        });
        let iss = r.match && db.issues.find((x) => x.key === r.match);
        if (!iss) {
          iss = { key: uid().slice(0, 8), title: r.newTitle || it.title.slice(0, 20), summary: "",
            query: null, lastCheckedAt: null, followUps: [], createdAt: new Date().toISOString() };
          db.issues.unshift(iss);
        }
        iss.summary = r.issueSummary || it.summary;
        iss.updatedAt = new Date().toISOString();
        iss.topic = iss.topic || it.tags[0] || "";
        it.issueKey = iss.key; it.clustered = true; it.linkReason = r.match ? (r.reason || "") : "";
        save(); render();
      } catch (e) { console.warn(e); break; }
    }
    // 3) 후속 보도 추적
    await track();
    // 4) 주간 매거진
    await buildWeekly();
  } finally { busy = false; render(); }
}

// 취향: 담기만 보지 않고 행동에 무게를 줘서 쌓음
//  담음 +1 · 다시 열어봄 +1 · 후속 요약 열어봄 +1 · 원문까지 봄 +1 · 질문 +2 · 메모 +3 · 지운 글 −2
//  즉시 따라가기 +2 · 그만 따라가기 −2 (그 흐름의 내 글 태그에)
function sig() { const g = (db.signals ||= { neg: {}, asks: [] }); g.pos ||= {}; return g; }
const issueTags = (iss) => [...new Set(db.items.filter((x) => x.issueKey === iss.key).flatMap((x) => (x.tags || []).slice(0, 3)))].filter((t) => t !== "뉴스");
const bump = (bag, tags, n = 1) => tags.forEach((t) => (sig()[bag][t] = (sig()[bag][t] || 0) + n));
function tasteProfile() {
  const tc = new Map(), sc = new Map();
  const add = (m, k, w) => k && k !== "뉴스" && m.set(k, (m.get(k) || 0) + w);
  for (const it of db.items) {
    const w = 1 + (it.openedAt ? 1 : 0);
    (it.tags || []).forEach((t) => add(tc, t, w));
    add(sc, it.source, w);
  }
  for (const iss of db.issues) {
    const tags = [...new Set(db.items.filter((x) => x.issueKey === iss.key).flatMap((x) => (x.tags || []).slice(0, 3)))];
    const w = iss.followUps.reduce((n, f) =>
      n + (f.viewedAt ? 1 : 0) + (f.origAt ? 1 : 0) + 2 * (f.qa || []).filter((x) => !x.err).length + 3 * (f.memos || []).length, 0);
    if (w) tags.forEach((t) => add(tc, t, w));
  }
  for (const [t, n] of Object.entries(sig().neg)) add(tc, t, -2 * n);
  for (const [t, n] of Object.entries(sig().pos)) add(tc, t, 2 * n);
  const top = (m, n) => [...m].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => k);
  const avoid = Object.entries(sig().neg).filter(([t]) => !(tc.get(t) > 0)).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([t]) => t);
  return { tags: top(tc, 12), sources: top(sc, 5), curious: sig().asks.slice(-5).map((a) => a.q), avoid };
}
const kindOf = (f) => f.kind || "follow";

// only: 그 흐름 하나만 지금 바로 확인 (즉시 따라가기)
async function track(force = false, only = null) {
  const now = Date.now();
  const targets = db.issues.filter((i) => {
    if (only) return i.key === only;
    if (i.stopped) return false;                     // 그만 따라가기 한 흐름
    const lastActivity = new Date(i.updatedAt || i.createdAt).getTime();
    const fresh = now - lastActivity < 15 * DAY;     // 15일 조용하면 멈춤 (30→15, 2026-12-10)
    const due = force || !i.lastCheckedAt || now - new Date(i.lastCheckedAt).getTime() > 6 * 3600000;
    return fresh && due;
  }).slice(0, 10);
  if (!targets.length) return;
  try {
    const { results = [] } = await callFn("followups", {
      fast: !!only, taste: tasteProfile(),
      issues: targets.map((i) => {
        const mine = db.items.filter((x) => x.issueKey === i.key);
        const since = i.lastCheckedAt || mine.map((x) => x.createdAt).sort()[0] || i.createdAt;
        return { key: i.key, title: i.title, summary: i.summary, query: i.query, since,
          mine: mine.map((x) => x.title).slice(0, 5),
          known: [...mine.map((x) => x.url), ...i.followUps.map((f) => f.url)] };
      }),
    });
    let added = 0;
    for (const r of results) {
      const iss = db.issues.find((i) => i.key === r.key); if (!iss) continue;
      iss.query = r.query || iss.query; iss.lastCheckedAt = new Date().toISOString();
      for (const a of r.articles || []) {
        if (iss.followUps.some((f) => f.url === a.url)) continue;
        iss.followUps.push({ ...a, seen: false, addedAt: new Date().toISOString() }); added++;
        iss.updatedAt = new Date().toISOString();
      }
    }
    save();
    if (added) notify("새로 이어진 소식", `담아둔 흐름에 새 정보 ${added}건이 이어졌어요`, "./?tab=issues");
  } catch (e) { console.warn(e); }
}

async function buildWeekly(force = false) {
  const start = weekStart(), key = start.toISOString();
  if (!force && (Date.now() < publishAt().getTime() || db.magazines.some((m) => m.week === key))) return;
  const since = start.getTime();
  const updates = (i) => i.followUps.filter((f) => new Date(f.publishedAt).getTime() >= since);
  const issues = db.issues.filter((i) => new Date(i.updatedAt || i.createdAt).getTime() >= since);
  const weekItems = db.items.filter((i) => new Date(i.createdAt).getTime() >= since);
  const unopened = weekItems.filter((i) => !i.openedAt && !i.tags.includes("뉴스") && i.summary != null).slice(0, 5);
  const res = await callFn("weekly", {
    issues: issues.map((i) => ({ key: i.key, title: i.title, summary: i.summary, updates: updates(i).map((f) => f.title) })),
    revisit: unopened.map((i) => ({ url: i.url, title: i.title, summary: i.summary || "", tags: i.tags })),
  });
  const mag = {
    week: key, createdAt: new Date().toISOString(), itemCount: weekItems.length,
    issues: (res.issues || []).map((b) => {
      const i = issues.find((x) => x.key === b.key);
      return i && { key: i.key, title: i.title, blurb: b.blurb, updates: updates(i).length };
    }).filter(Boolean),
    revisit: (res.revisit || []).map((r) => {
      const i = unopened.find((x) => x.url === r.url);
      return i && { url: i.url, title: i.title, line: r.line, category: i.tags[0] || "웹" };
    }).filter(Boolean),
    script: res.script || "",
  };
  db.magazines = db.magazines.filter((m) => m.week !== key);
  db.magazines.unshift(mag); save();
  prepareAudio(mag.script);
  if (!force) notify("이번 주 매거진이 나왔어요", `담은 것 ${mag.itemCount}개를 엮었어요`, "./?tab=magazine");
}

// ---------- 알림 ----------
async function notify(title, body, url) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const reg = await navigator.serviceWorker?.getRegistration();
  const opt = { body, icon: "icons/icon-192.png", badge: "icons/icon-192.png", data: { url } };
  reg ? reg.showNotification(title, opt) : new Notification(title, opt);
}
async function askNotify() {
  if (!("Notification" in window)) { toast("이 브라우저는 알림을 지원하지 않아요"); return; }
  const p = await Notification.requestPermission();
  toast(p === "granted" ? "알림을 켰어요" : "알림이 꺼져 있어요");
  render();
}

// ---------- 밤 10시 '오늘 엮음' 알림 (Web Push: 앱을 안 열어도 옴) ----------
// 서버가 동기화된 저장함을 보고 요약해서 보내요 → 자동 동기화가 켜져 있어야 해요
const PUSH = () => localStorage.getItem("yeokeum.push") === "on";
const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window && !!CFG.VAPID_PUBLIC;
function b64key(s) {
  const b = atob((s + "===".slice((s.length + 3) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}
async function enablePush() {
  if (!pushSupported()) { toast("이 브라우저는 알림을 지원하지 않아요"); return; }
  if (SYNC() !== "on") { localStorage.setItem("yeokeum.pushPending", "1"); showSyncAsk(); toast("알림은 자동 동기화가 켜져 있어야 와요"); return; }
  const p = await Notification.requestPermission();
  if (p !== "granted") { toast("폰 설정에서 엮음 알림을 허용해 주세요"); return; }
  try {
    const reg = await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) ||
      (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64key(CFG.VAPID_PUBLIC) }));
    await pushSync();   // 서버가 최신 저장함을 보도록
    await callFn("push", { action: "subscribe", code: syncCode(), sub: sub.toJSON(), hour: 22 });
    localStorage.setItem("yeokeum.push", "on"); localStorage.removeItem("yeokeum.pushPending");
    await callFn("push", { action: "test", code: syncCode() });   // 지금 미리보기 한 번
    toast("켰어요. 매일 밤 10시에 와요"); render(); if (!$("#backup").hidden) openBackup();
  } catch (e) { console.warn(e); toast("알림을 켜지 못했어요. 잠시 뒤 다시 해 주세요"); }
}
async function disablePush() {
  try {
    const reg = await navigator.serviceWorker.ready, sub = await reg.pushManager.getSubscription();
    if (sub) { await callFn("push", { action: "unsubscribe", endpoint: sub.endpoint }).catch(() => {}); await sub.unsubscribe(); }
  } catch (e) { console.warn(e); }
  localStorage.setItem("yeokeum.push", "off"); toast("밤 알림을 껐어요"); render(); if (!$("#backup").hidden) openBackup();
}
function pushBanner() {
  if (PUSH() || localStorage.getItem("yeokeum.push") === "off" || !pushSupported() || !db.items.length) return "";
  return `<div class="banner"><div><b>밤 10시에 '오늘 엮음' 받기</b><br>오늘 담은 것과 새 소식을 한 줄로 알려드려요.</div>
    <button data-act="pushon">켜기</button></div>`;
}

// ---------- 오늘 (밤 알림을 누르면 열리는 화면) ----------
function kstToday() { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); }
function viewToday() {
  const since = kstToday(), isToday = (t) => t && new Date(t).getTime() >= since;
  const items = db.items.filter((i) => isToday(i.createdAt));
  const fresh = db.issues.map((iss) => ({ iss, fs: iss.followUps.filter((f) => f.addedAt ? isToday(f.addedAt) : !f.seen) })).filter((x) => x.fs.length);
  const again = db.items.filter((i) => !i.openedAt && !isToday(i.createdAt)).slice(0, 3);
  const d = new Date();
  const sec = (title, body) => `<div class="tsec"><div class="tsh">${title}</div>${body}</div>`;
  return `<button class="back" data-act="home">‹ 저장함</button>
    <div class="top" style="padding-top:6px"><div class="big">오늘 엮음</div></div>
    <div class="sub">${d.getMonth() + 1}월 ${d.getDate()}일 · 담은 것 ${items.length} · 새 소식 ${fresh.reduce((n, x) => n + x.fs.length, 0)}</div>
    ${sec("오늘 담은 것", items.length ? items.map(itemCard).join("") : `<div class="tempty">오늘은 아직 담은 게 없어요</div>`)}
    ${sec("새로 이어진 소식", fresh.length ? fresh.map(({ iss, fs }) => `<div class="card" data-issue="${esc(iss.key)}">
        <div class="c">${esc(iss.title)} · ${fs.length}건</div>
        ${fs.slice(0, 3).map((f) => `<div class="h" style="font-size:15px;margin-top:4px">${esc(cleanTitle(f.title))}</div>`).join("")}</div>`).join("") : `<div class="tempty">새 소식은 아직 없어요</div>`)}
    ${again.length ? sec("다시 볼 글", again.map(itemCard).join("")) : ""}`;
}

// ---------- 음성 브리핑 ----------
// 1순위: Gemini 3.8 Flash TTS(서버 tts 함수) → 실패하면 폰 기본 음성으로
const VOICE = () => localStorage.getItem("yeokeum.voice") || "Sulafat";
let player = null;            // { stop, loading }
function chunks(text) {
  const sents = text.replace(/\s+/g, " ").match(/[^.!?。…]+[.!?。…]*\s*/g) || [text];
  const out = []; let cur = "";
  for (const t of sents) { if ((cur + t).length > 450 && cur) { out.push(cur.trim()); cur = ""; } cur += t; }
  if (cur.trim()) out.push(cur.trim());
  return out;
}
async function ttsBlob(text) {
  const key = `${CFG.SUPABASE_URL}/tts-cache/${VOICE()}/${encodeURIComponent(text.slice(0, 80))}-${text.length}`;
  const cache = "caches" in window ? await caches.open("yeokeum-tts") : null;
  const hit = cache && (await cache.match(key));
  if (hit) return hit.blob();
  const r = await fetch(`${CFG.SUPABASE_URL}/functions/v1/tts`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${CFG.SUPABASE_ANON_KEY}`, apikey: CFG.SUPABASE_ANON_KEY, "x-yeokeum-code": localStorage.getItem("yeokeum.code") || "" },
    body: JSON.stringify({ text, voice: VOICE() }),
  });
  if (!r.ok) throw new Error("tts " + r.status);
  const blob = await r.blob();
  if (cache) await cache.put(key, new Response(blob, { headers: { "Content-Type": "audio/wav" } }));
  return blob;
}
function speakDevice(text) {
  if (!("speechSynthesis" in window)) { toast("음성을 지원하지 않는 브라우저예요"); return; }
  const u = new SpeechSynthesisUtterance(text);
  u.lang = "ko-KR"; u.rate = 1.0;
  const ko = speechSynthesis.getVoices().find((v) => v.lang?.startsWith("ko"));
  if (ko) u.voice = ko;
  u.onend = () => { player = null; render(); };
  player = { stop: () => speechSynthesis.cancel(), loading: false };
  speechSynthesis.speak(u); render();
}
// 매거진이 나오면 목소리를 미리 만들어 폰에 저장 → ▶ 듣기가 바로 재생 (이미 있으면 비용 0)
let preparing = null;
function prepareAudio(text) {
  if (!text || !aiReady() || preparing === text) return;
  preparing = text;
  (async () => { for (const part of chunks(text)) { try { await ttsBlob(part); } catch { break; } } preparing = null; })();
}

async function speak(text) {
  if (player) { player.stop(); player = null; render(); return; }
  if (!text) return;
  if (!aiReady()) { speakDevice(text); return; }
  const parts = chunks(text); let stopped = false, audio = null;
  player = { stop: () => { stopped = true; audio?.pause(); }, loading: true }; render();
  try {
    let next = ttsBlob(parts[0]);
    for (let i = 0; i < parts.length && !stopped; i++) {
      const blob = await next;
      if (i + 1 < parts.length) next = ttsBlob(parts[i + 1]);   // 다음 문단 미리 받기
      if (stopped) break;
      audio = new Audio(URL.createObjectURL(blob));
      if (player) { player.loading = false; render(); }
      await new Promise((ok) => { audio.onended = ok; audio.onpause = ok; audio.play().catch(ok); });
      URL.revokeObjectURL(audio.src);
    }
  } catch (e) {
    if (!stopped) { toast("AI 목소리를 못 불러와서 기본 음성으로 읽어요"); player = null; speakDevice(text); return; }
  }
  player = null; render();
}

// ---------- 화면 ----------
let tab = "library", query = "", openIssue = null;
let facet = localStorage.getItem("yeokeum.facet") || "all";   // all | topic | source
let pick = localStorage.getItem("yeokeum.pick") || "";
function setFilter(f, p) { facet = f; pick = p; localStorage.setItem("yeokeum.facet", f); localStorage.setItem("yeokeum.pick", p); render(); }
function go(t) { tab = t; openIssue = null; render(); scrollTo(0, 0); }
document.querySelectorAll(".nav button").forEach((b) => (b.onclick = () => go(b.dataset.tab)));

function openItem(id) {
  const it = db.items.find((i) => i.id === id); if (!it) return;
  it.openedAt = new Date().toISOString(); save();
  window.open(it.url, "_blank", "noopener");
}
function delItem(id) {
  if (!confirm("삭제할까요?")) return;
  const it = db.items.find((i) => i.id === id);
  (it?.tags || []).filter((t) => t !== "뉴스").slice(0, 3).forEach((t) => (sig().neg[t] = (sig().neg[t] || 0) + 1));
  db.items = db.items.filter((i) => i.id !== id); save(); render();
}

let deferredInstall = null;
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferredInstall = e; render(); });
const isStandalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent);

function installBanner() {
  if (isStandalone()) return "";
  if (deferredInstall) return `<div class="banner">앱으로 설치하면 공유 메뉴에 엮음이 떠요<button data-act="install">설치</button></div>`;
  if (isIOS()) return `<div class="banner">사파리 공유 → ‘홈 화면에 추가’로 설치해요</div>`;
  return "";
}

function itemCard(i) {
  const tags = i.tags.length ? `<div class="t">${i.tags.map((t) => "#" + esc(t)).join("  ")}</div>` : "";
  const summary = i.summary == null
    ? `<div class="s pending">${aiReady() ? "AI가 정리하는 중…" : "AI 연결 전이에요"}</div>`
    : i.summary ? `<div class="s">${esc(i.summary)}</div>` : "";
  return `<div class="card" data-open="${i.id}">
    <div class="row"><div class="h">${esc(i.title)}</div><button class="del" data-del="${i.id}">×</button></div>
    <div class="c"><span class="src ${srcClass(srcOf(i))}">${esc(srcOf(i))}</span>${esc(hostOf(i.url))} · ${ago(i.createdAt)}</div>
    ${i.note ? `<div class="m">“${esc(i.note)}”</div>` : ""}${summary}${tags}</div>`;
}

const SRC_CLASS = { "인스타": "ig", "유튜브": "yt", "X": "x", "스레드": "x", "틱톡": "x",
  "네이버 뉴스": "nv", "네이버 블로그": "nv", "다음": "nw", "페이스북": "fb", "네이버 카페": "nv", "다음 카페": "nw", "밴드": "band", "브런치": "x", "카카오스토리": "ks", "링크드인": "fb" };
function srcClass(s) { return SRC_CLASS[s] || "web"; }

// 출처: 아는 SNS는 이름 그대로, 나머지 링크는 ‘주소로 저장’ 하나로
const KNOWN_SRC = new Set(["인스타", "X", "스레드", "유튜브", "네이버 블로그", "네이버 뉴스", "다음", "틱톡", "페이스북", "네이버 카페", "다음 카페", "밴드", "브런치", "카카오스토리", "링크드인"]);
const srcOf = (i) => { const s = sourceOf(i.url); return KNOWN_SRC.has(s) ? s : "주소로 저장"; };
// 주제: 첫 번째 태그(대표 주제)만, 상위 7개 + 나머지는 ‘기타’
const TOPIC_MAX = 7;
function topTopics() {
  const m = new Map();
  for (const i of db.items) { const k = i.tags[0]; if (k) m.set(k, (m.get(k) || 0) + 1); }
  return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ko")).slice(0, TOPIC_MAX).map(([k]) => k);
}
function topicOf(i, top) { const k = i.tags[0]; return !k ? "미분류" : top.includes(k) ? k : "기타"; }
// 출처도 많이 쓴 순 7개, 나머지 SNS는 ‘기타’, 모르는 주소는 ‘주소로 저장’
function topSources() {
  const m = new Map();
  for (const i of db.items) { const k = srcOf(i); if (k !== "주소로 저장") m.set(k, (m.get(k) || 0) + 1); }
  return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "ko")).slice(0, TOPIC_MAX).map(([k]) => k);
}
function srcKey(i, top) { const k = srcOf(i); return k === "주소로 저장" || top.includes(k) ? k : "기타"; }
function keyOf(kind, i, top) { return kind === "topic" ? topicOf(i, top) : srcKey(i, top); }

function counts(kind) {
  const top = kind === "topic" ? topTopics() : topSources(), m = new Map();
  for (const i of db.items) { const k = keyOf(kind, i, top); m.set(k, (m.get(k) || 0) + 1); }
  const tail = new Set(["기타", "미분류", "주소로 저장"]);
  return [...m].sort((a, b) => (tail.has(a[0]) - tail.has(b[0])) || b[1] - a[1] || a[0].localeCompare(b[0], "ko"));
}

function filterBar() {
  if (!db.items.length) return "";
  const seg = [["all", "전체"], ["topic", "주제"], ["source", "출처"]].map(([k, l]) =>
    `<button class="${facet === k ? "on" : ""}" data-facet="${k}">${l}</button>`).join("");
  let chips = "";
  if (facet !== "all") {
    const list = counts(facet);
    chips = list.length
      ? `<div class="chips">${list.map(([k, n]) =>
          `<button class="chip ${pick === k ? "on" : ""}" data-pick="${esc(k)}">${esc(k)}<b>${n}</b></button>`).join("")}</div>`
      : `<div class="sub">${facet === "topic" ? "AI가 태그를 달면 주제가 생겨요" : ""}</div>`;
  }
  return `<div class="seg">${seg}</div>${chips}`;
}

function viewLibrary() {
  const q = query.toLowerCase();
  let list = db.items.filter((i) => !q ||
    [i.title, i.summary, i.note, i.source, ...i.tags].join(" ").toLowerCase().includes(q));
  if (facet !== "all" && pick) { const top = facet === "topic" ? topTopics() : topSources(); list = list.filter((i) => keyOf(facet, i, top) === pick); }
  return `<div class="top"><div class="big">저장함</div><div class="top-btns">
      <button class="ghost-btn" data-act="backup">백업</button>
      <button class="icon-btn" data-act="add">+</button></div></div>
    <input class="search" id="q" placeholder="제목·태그·요약 검색" value="${esc(query)}">
    ${installBanner()}${syncBanner()}${pushBanner()}${filterBar()}
    ${list.length ? list.map(itemCard).join("") : `<div class="empty"><img src="icons/mascot.png" alt="">
      <div>${q || pick ? "찾는 게 없어요" : "아직 담은 게 없어요.<br>SNS나 뉴스에서 공유 → 엮음을 눌러보세요."}</div></div>`}`;
}

// ---------- 백업 (폰을 바꾸거나 잃어버릴 때 대비) ----------
function openBackup() {
  $("#bkInfo").textContent = `담은 것 ${db.items.length}개 · 사건 ${db.issues.length}개 · 매거진 ${db.magazines.length}개`;
  const on = SYNC() === "on", d = daysSince("yeokeum.lastSync");
  $("#bkSyncInfo").textContent = on ? `자동 동기화 켜짐 · ${d === null ? "곧 저장해요" : d === 0 ? "오늘 저장됨" : `${d}일 전 저장`}` : "자동 동기화 꺼짐 · 파일로 직접 챙겨주세요";
  $("#bkSync").textContent = on ? "자동 동기화 끄기" : "자동 동기화 켜기";
  $("#bkShowCode").hidden = !on;
  $("#bkPush").hidden = !pushSupported();
  $("#bkPush").textContent = PUSH() ? "밤 10시 알림 끄기" : "밤 10시 알림 켜기";
  $("#backup").hidden = false;
}
async function exportBackup() {
  const d = new Date(), stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  const name = `yeokeum-backup-${stamp}.json`;
  localStorage.setItem("yeokeum.lastBackup", d.toISOString());
  const blob = new Blob([JSON.stringify({ app: "yeokeum", version: 1, exportedAt: d.toISOString(), ...db })], { type: "application/json" });
  const file = new File([blob], name, { type: "application/json" });
  // 폰: 공유 시트로 드라이브·카톡 나에게 보내기 등에 바로 저장
  if (navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file], title: "엮음 백업" }); toast("백업 파일을 보냈어요"); return; }
    catch (e) { if (e.name === "AbortError") return; }
  }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  toast("다운로드 폴더에 저장했어요");
}
async function importBackup(file) {
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== "yeokeum" || !Array.isArray(data.items)) throw new Error("bad");
    const seen = new Set(db.items.map((i) => i.url));
    const newItems = data.items.filter((i) => i && i.url && !seen.has(i.url));
    const issueKeys = new Set(db.issues.map((i) => i.key));
    const weeks = new Set(db.magazines.map((m) => m.week));
    db.items = [...db.items, ...newItems].sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
    db.issues = [...db.issues, ...(data.issues || []).filter((i) => i && !issueKeys.has(i.key))];
    db.magazines = [...db.magazines, ...(data.magazines || []).filter((m) => m && !weeks.has(m.week))]
      .sort((a, b) => (b.week || "").localeCompare(a.week || ""));
    save(); $("#backup").hidden = true; render();
    toast(`${newItems.length}개를 불러왔어요`);
  } catch { toast("엮음 백업 파일이 아니에요"); }
}
$("#bkExport").onclick = exportBackup;
$("#bkImport").onclick = () => $("#bkFile").click();
$("#bkFile").onchange = (e) => { const f = e.target.files[0]; if (f) importBackup(f); e.target.value = ""; };
$("#bkPush").onclick = () => (PUSH() ? disablePush() : enablePush());
$("#bkClose").onclick = () => ($("#backup").hidden = true);

// ---------- 동기화 (최초 1회 동의 → 자동 / 거절 → 수동 안내 + 7일 백업 알림) ----------
// yeokeum.sync: "on" | "off" | 없음(아직 안 물어봄)
function SYNC() { return localStorage.getItem("yeokeum.sync"); }
function syncCode() { return localStorage.getItem("yeokeum.syncCode") || ""; }
function newCode() {
  const A = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789", r = crypto.getRandomValues(new Uint8Array(16));
  return [...r].map((x) => A[x % A.length]).join("").match(/.{4}/g).join("-");
}
var syncTimer = null;
function syncSoon() {
  if (SYNC() !== "on" || !aiReady()) return;
  clearTimeout(syncTimer); syncTimer = setTimeout(pushSync, 3000);
}
async function pushSync() {
  try {
    await callFn("sync", { action: "put", code: syncCode(), data: { app: "yeokeum", version: 1, ...db } });
    localStorage.setItem("yeokeum.lastSync", new Date().toISOString());
  } catch { /* 오프라인이면 다음 저장 때 다시 */ }
}
function daysSince(k) { const t = localStorage.getItem(k); return t ? Math.floor((Date.now() - new Date(t)) / 864e5) : null; }
function syncBanner() {
  if (SYNC() !== "off" || !db.items.length) return "";
  const d = daysSince("yeokeum.lastBackup");
  if (d !== null && d < 7) return "";
  return `<div class="banner"><div><b>${d === null ? "아직 백업한 적이 없어요" : `백업한 지 ${d}일 됐어요`}</b><br>캐시를 지우거나 폰을 바꾸면 담은 게 사라져요.</div>
    <button data-act="backup">백업</button></div>`;
}
function showSyncAsk() { $("#syncAsk").hidden = false; }
async function turnOnSync(code) {
  localStorage.setItem("yeokeum.sync", "on");
  localStorage.setItem("yeokeum.syncCode", code || newCode());
  $("#syncAsk").hidden = true;
  showCode();
  pushSync();
  if (localStorage.getItem("yeokeum.pushPending")) enablePush();   // 알림 켜려다 동기화부터 켠 경우 이어서
}
function showCode() {
  $("#scCode").textContent = syncCode();
  $("#syncCode").hidden = false;
}
async function restoreByCode() {
  const code = prompt("다른 폰에서 쓰던 동기화 코드를 넣어주세요 (예: ABCD-EFGH-JKLM-NPQR)");
  if (!code) return;
  const c = code.toUpperCase().trim();
  try {
    const res = await callFn("sync", { action: "get", code: c });
    const blob = new Blob([JSON.stringify(res.data)]);
    await importBackup(new File([blob], "sync.json"));
    localStorage.setItem("yeokeum.sync", "on"); localStorage.setItem("yeokeum.syncCode", c);
    $("#syncAsk").hidden = true; $("#backup").hidden = true; pushSync(); render();
  } catch { toast("그 코드로 저장된 게 없어요"); }
}
$("#saYes").onclick = () => turnOnSync();
$("#saNo").onclick = () => { localStorage.setItem("yeokeum.sync", "off"); $("#syncAsk").hidden = true; $("#syncManual").hidden = false; render(); };
$("#saRestore").onclick = restoreByCode;
$("#smBackup").onclick = () => { $("#syncManual").hidden = true; exportBackup(); };
$("#smOk").onclick = () => ($("#syncManual").hidden = true);
$("#scCopy").onclick = async () => { try { await navigator.clipboard.writeText(syncCode()); toast("코드를 복사했어요"); } catch { toast("길게 눌러 복사해 주세요"); } };
$("#scClose").onclick = () => ($("#syncCode").hidden = true);
$("#bkSync").onclick = () => {
  if (SYNC() === "on") {
    if (!confirm("자동 동기화를 끌까요? 서버에 저장된 사본도 지워요.")) return;
    callFn("sync", { action: "delete", code: syncCode() }).catch(() => {});
    localStorage.setItem("yeokeum.sync", "off"); localStorage.removeItem("yeokeum.syncCode");
    toast("자동 동기화를 껐어요"); openBackup(); render();
  } else { $("#backup").hidden = true; turnOnSync(); }
};
$("#bkShowCode").onclick = () => { $("#backup").hidden = true; showCode(); };
$("#bkRestore").onclick = restoreByCode;

function unseen(i) { return i.followUps.filter((f) => !f.seen).length; }

// ---------- 새로고침 = 랜덤 3개 꺼내보기 ----------
// 원래 4번째부터 끝(멈춘 흐름 제외) 중 3개를 맨 위로. 원래 1~3번은 4~6번으로 밀림.
// 꺼낸 걸 누르면 boost +1 → 다음부터 3칸 위. 안 누르면 감점 없이 제자리.
let shuffleKeys = [];
function baseIssues() {
  // 최근 소식 순 → 꺼내서 골라본 흐름은 고른 횟수 × 3칸씩 위로 (한 번에 맨 위로 튀지 않게)
  const live = db.issues.filter((i) => !i.stopped).sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""));
  const score = new Map(live.map((i, n) => [i.key, n - 3 * (i.boost || 0) - (i.boost ? 0.5 : 0)]));
  live.sort((a, b) => score.get(a.key) - score.get(b.key));
  return [...live, ...db.issues.filter((i) => i.stopped)];
}
function reshuffle() {
  const pool = baseIssues().slice(3).filter((i) => !i.stopped).map((i) => i.key);
  if (!pool.length) { shuffleKeys = []; return; }
  let pick;
  for (let t = 0; t < 6; t++) {      // 바로 전과 똑같은 3개는 피해요
    const p = [...pool]; pick = [];
    while (pick.length < 3 && p.length) pick.push(p.splice(Math.floor(Math.random() * p.length), 1)[0]);
    if (pool.length <= 3 || pick.some((k) => !shuffleKeys.includes(k))) break;
  }
  shuffleKeys = pick;
}

function viewIssues() {
  if (openIssue) return viewTimeline(openIssue);
  // 기본 순서: 멈춘 흐름은 맨 뒤 → 발견에서 골라본 가점(boost) 높은 순 → 최근 소식 순
  const base = baseIssues();
  const shuf = shuffleKeys.map((k) => base.find((i) => i.key === k)).filter(Boolean);
  const list = [...shuf, ...base.filter((i) => !shuffleKeys.includes(i.key))];
  return `<div class="top"><div class="big">타임라인</div><button class="icon-btn" data-act="track" title="새 소식 확인">↻</button></div>
    <div class="sub">담은 것들을 이야기 흐름별로 엮었어요</div>
    ${list.length ? list.map((i) => {
      const n = unseen(i), mine = db.items.filter((x) => x.issueKey === i.key).length;
      const sh = shuffleKeys.includes(i.key);
      return `<div class="card${i.stopped ? " stopped" : ""}${sh ? " shuf" : ""}" data-issue="${i.key}"${sh ? ` data-shuf="1"` : ""}>${sh ? `<div class="shuf-tag">다시 꺼내본 흐름</div>` : ""}<div class="row"><div class="h">${esc(i.title)}</div>${i.stopped ? `<span class="fstat">멈춤</span>` : ""}
        ${n ? `<span class="nbadge">${n}</span>` : ""}</div>
        <div class="s">${esc(i.summary)}</div>
        <div class="c">${i.topic ? `#${esc(i.topic)} · ` : ""}내가 담은 ${mine} · 후속 ${i.followUps.filter((f) => kindOf(f) === "follow").length} · 관련 ${i.followUps.filter((f) => kindOf(f) === "related").length} · ${ago(i.updatedAt || i.createdAt)}</div></div>`;
    }).join("") : `<div class="empty"><img src="icons/mascot.png" alt=""><div>담은 게 쌓이면 이야기 흐름별 타임라인이 생겨요</div></div>`}`;
}

let tlView = localStorage.getItem("yeokeum.tlview") || "map";
const openBranches = new Set();
const md = (t) => { const d = new Date(t); return `${d.getMonth() + 1}/${String(d.getDate()).padStart(2, "0")}`; };
const cleanTitle = (t) => (t || "").replace(/\s+-\s+[^-]{1,20}$/, "");

// 즉시 따라가기 결과: 버튼 바로 밑에 (찾는 중 → 새 소식 목록 또는 '아직 없어요')
const nowState = new Map();   // key → { loading } | { urls: [...] }
function nowBox(iss) {
  const st = nowState.get(iss.key); if (!st) return "";
  if (st.loading) return `<div class="nowbox"><div class="ld">새 소식 찾는 중…</div></div>`;
  const fs = st.urls.map((u) => iss.followUps.find((f) => f.url === u)).filter(Boolean);
  if (!fs.length) return `<div class="nowbox"><div class="nowempty">아직 새 소식이 없어요</div></div>`;
  return `<div class="nowbox"><div class="k">방금 이어진 소식 ${fs.length}건</div>${fs.map((f) => `<a class="nowit" href="${esc(f.url)}" data-fu="${esc(f.url)}">
    <div class="c">${kindOf(f) === "related" ? "관련" : "후속"} · ${md(f.publishedAt)}${outletOf(f.title) ? ` · ${esc(outletOf(f.title))}` : ""}</div>
    <div class="h">${esc(cleanTitle(f.title))}</div>${f.summary ? `<div class="s">${esc(f.summary)}</div>` : ""}</a>`).join("")}</div>`;
}
function viewTimeline(key) {
  const iss = db.issues.find((i) => i.key === key);
  if (!iss) { openIssue = null; return viewIssues(); }
  const evs = [
    ...db.items.filter((x) => x.issueKey === key).map((x) => ({ t: x.createdAt, title: x.title, s: x.summary, url: x.url, id: x.id, mine: true, why: x.linkReason, src: x.source })),
    ...iss.followUps.map((f) => ({ t: f.publishedAt, title: f.title, s: f.summary, url: f.url, mine: false, isNew: !f.seen, kind: kindOf(f), why: f.reason, taste: f.taste || 0, memos: f.memos })),
  ].sort((a, b) => b.t.localeCompare(a.t));
  // 열어본 순간 읽음 처리 (다음 렌더부터 NEW 사라짐)
  setTimeout(() => { iss.followUps.forEach((f) => (f.seen = true)); save(); updateBadge(); }, 0);
  if (!viewTimeline.pf?.has(key)) { (viewTimeline.pf ||= new Set()).add(key); setTimeout(() => prefetchBriefs(key), 300); }
  const seg = `<div class="seg" style="margin-top:4px"><button data-act="tlview" data-v="flow" class="${tlView === "flow" ? "on" : ""}">흐름</button><button data-act="tlview" data-v="map" class="${tlView === "map" ? "on" : ""}">맵</button></div>`;
  return `<button class="back" data-act="back">‹ 타임라인</button>
    <div class="top" style="padding-top:6px"><div class="big" style="font-size:24px">${esc(iss.title)}</div></div>
    <div class="sub">${iss.topic ? `#${esc(iss.topic)} · ` : ""}${esc(iss.summary)}</div>
    <div class="follow">${iss.stopped
      ? `<span class="fstat">따라가기 멈춤</span><button class="fb on" data-act="follownow" data-k="${esc(key)}">다시 따라가기</button>`
      : `<button class="fb on" data-act="follownow" data-k="${esc(key)}">즉시 따라가기</button><button class="fb" data-act="stopfollow" data-k="${esc(key)}">그만 따라가기</button>`}</div>
    ${nowBox(iss)}
    ${seg}
    ${tlView === "map" ? viewMap(evs) : viewFlow(evs)}
    <div class="sub legend">● 내가 담음 &nbsp; <span style="color:var(--accent)">●</span> 후속 &nbsp; <span style="color:var(--accent)">○</span> 관련 새 정보</div>`;
}

function viewFlow(evs) {
  return `<div class="tl">${evs.map((e) => `<div class="ev ${e.mine ? "" : e.kind === "related" ? "fu rel" : "fu"}"><span class="dot"></span>
      <a href="${esc(e.url)}" target="_blank" rel="noopener" ${e.id ? `data-opened="${e.id}"` : `data-fu="${esc(e.url)}"`}>
      <div class="c">${ago(e.t)} · ${e.mine ? `내가 담음${e.src ? ` · ${esc(e.src)}` : ""}` : e.kind === "related" ? "관련" : "후속"}${e.isNew ? '<span class="new">NEW</span>' : ""}${e.taste >= 70 ? `<span class="tq">취향 ${e.taste}%</span>` : ""}</div>
      <div class="h" style="font-size:15px">${esc(e.title)}</div>
      ${e.s ? `<div class="s">${esc(e.s)}</div>` : ""}
      ${e.why ? `<div class="why">↳ ${esc(e.why)}</div>` : ""}${memoHTML(e.memos)}</a></div>`).join("")}</div>`;
}

// C안: 가운데 줄기 = 시간순(내가 담음·후속), 관련 새 정보 = 그 시점 옆 곁가지 (취향순, 2개까지 보이고 나머진 접힘)
function viewMap(evs) {
  const spine = evs.filter((e) => e.kind !== "related").sort((a, b) => a.t.localeCompare(b.t));
  const rel = evs.filter((e) => e.kind === "related").sort((a, b) => b.taste - a.taste || b.t.localeCompare(a.t));
  if (!spine.length) return viewFlow(evs);
  const branches = spine.map(() => []);
  for (const r of rel) {
    let k = 0;
    spine.forEach((n, j) => { if (n.t <= r.t) k = j; });
    branches[k].push(r);
  }
  return `<div class="mm">${spine.map((n, j) => {
    const br = branches[j], key = n.url, open = openBranches.has(key);
    const shown = open ? br : br.slice(0, 2);
    return `<div class="mm-node ${n.mine ? "" : "fu"}"><span class="dot"></span>
      <a href="${esc(n.url)}" target="_blank" rel="noopener" ${n.id ? `data-opened="${n.id}"` : `data-fu="${esc(n.url)}"`}>
        <div class="c">${md(n.t)} · ${n.mine ? `내가 담음${n.src ? ` · ${esc(n.src)}` : ""}` : "후속"}${n.isNew ? '<span class="new">NEW</span>' : ""}</div>
        <div class="h">${esc(cleanTitle(n.title))}</div>${memoHTML(n.memos)}</a>
      ${shown.map((r) => `<a class="mm-br" href="${esc(r.url)}" target="_blank" rel="noopener" data-fu="${esc(r.url)}">
        <div class="t"><b>관련</b> ${esc(cleanTitle(r.title))}</div>
        <div class="m">${r.why ? esc(r.why) : md(r.t)}${r.taste >= 70 ? `<span class="tq">취향 ${r.taste}%</span>` : ""}${r.isNew ? '<span class="new">NEW</span>' : ""}</div>${memoHTML(r.memos)}</a>`).join("")}
      ${br.length > 2 ? `<button class="mm-more" data-act="branch" data-k="${esc(key)}">${open ? "접기" : `+ ${br.length - 2}개 더 보기`}</button>` : ""}
    </div>`;
  }).join("")}</div>`;
}

function viewMagazine() {
  const m = db.magazines[0];
  const notifyBtn = "Notification" in window && Notification.permission !== "granted"
    ? `<div class="banner">일요일 아침 9시에 매거진 알림을 받아요<button data-act="notify">알림 켜기</button></div>` : "";
  const make = `<button class="btn line" data-act="weekly" style="width:calc(100% - 32px);margin:14px 16px">지금 만들기</button>`;
  if (!m) return `<div class="top"><div class="big">매거진</div></div>${notifyBtn}
    <div class="empty"><img src="icons/mascot.png" alt=""><div>매주 일요일 오전 9시에<br>한 주 동안 담은 걸 엮어 드려요</div></div>${make}`;
  const w = new Date(m.week), speaking = !!player;
  return `<div class="top"><div class="big">매거진</div></div>${notifyBtn}
    <div class="mag-hero"><img src="icons/mascot.png" alt=""><div>
      <div class="c" style="color:#555">${w.getMonth() + 1}월 ${w.getDate()}일 주 · 담은 것 ${m.itemCount}개</div>
      <div class="h">이번 주 엮음</div>
      ${m.script ? `<button class="play" data-act="speak">${speaking ? (player.loading ? "… 준비 중" : "■ 멈추기") : "▶ 듣기"}</button>` : ""}</div></div>
    ${m.issues.length ? `<div class="sec">사건은 이렇게 흘러갔어요</div>` + m.issues.map((i) =>
      `<div class="card" data-issue="${i.key}"><div class="h">${esc(i.title)}</div><div class="s">${esc(i.blurb)}</div>
       ${i.updates ? `<div class="t">새 소식 ${i.updates}건</div>` : ""}</div>`).join("") : ""}
    ${(() => { const qs = weekMemos(m.week); return qs.length ? `<div class="sec">내가 궁금했던 것</div>` + qs.map((q) =>
      `<div class="card" data-issue="${q.key}"><div class="c">${esc(q.issue)} · ${esc(cleanTitle(q.title))}</div><div class="s">✎ ${esc(q.text)}</div></div>`).join("") : ""; })()}
    ${m.revisit.length ? `<div class="sec">담아두고 안 본 것</div>` + m.revisit.map((r) => {
      const it = db.items.find((x) => x.url === r.url);
      return `<div class="card" ${it ? `data-open="${it.id}"` : ""}><div class="h" style="font-size:15px">${esc(r.title)}</div>
       <div class="s">${esc(r.line)}</div><div class="t">#${esc(r.category)}</div></div>`;
    }).join("") : ""}
    ${make}`;
}

function updateBadge() {
  $("#badge").hidden = !db.issues.some((i) => unseen(i) > 0);
}

function render() {
  document.querySelectorAll(".nav button").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
  updateBadge();
  const v = $("#view");
  v.innerHTML = tab === "today" ? viewToday() : tab === "library" ? viewLibrary() : tab === "issues" ? viewIssues() : viewMagazine();
  const q = $("#q");
  if (q) q.oninput = (e) => {
    query = e.target.value; const pos = e.target.selectionStart; render();
    const n = $("#q"); n.focus(); n.setSelectionRange(pos, pos);
  };
}

$("#view").addEventListener("click", async (e) => {
  const el = e.target.closest("[data-fu],[data-del],[data-open],[data-issue],[data-act],[data-opened],[data-facet],[data-pick]");
  if (!el) return;
  if (el.dataset.fu) { e.preventDefault(); return openInfo(openIssue, el.dataset.fu); }
  if (el.dataset.facet) return setFilter(el.dataset.facet, "");
  if (el.dataset.pick != null) return setFilter(facet, pick === el.dataset.pick ? "" : el.dataset.pick);
  if (el.dataset.del) { e.stopPropagation(); return delItem(el.dataset.del); }
  if (el.dataset.opened) { const it = db.items.find((i) => i.id === el.dataset.opened); if (it) { it.openedAt = new Date().toISOString(); save(); } return; }
  if (el.dataset.open) return openItem(el.dataset.open);
  if (el.dataset.shuf) {   // 꺼내본 흐름을 골랐어요 → 가점
    const iss = db.issues.find((i) => i.key === el.dataset.issue);
    if (iss) { iss.boost = (iss.boost || 0) + 1; bump("pos", issueTags(iss)); shuffleKeys = shuffleKeys.filter((k) => k !== iss.key); save(); }
  }
  if (el.dataset.issue) { tab = "issues"; openIssue = el.dataset.issue; render(); scrollTo(0, 0); return; }
  const act = el.dataset.act;
  if (act === "add") openSheet();
  if (act === "backup") openBackup();
  if (act === "pushon") enablePush();
  if (act === "home") { tab = "library"; history.replaceState(null, "", "./"); render(); }
  if (act === "back") { openIssue = null; render(); }
  if (act === "tlview") { tlView = el.dataset.v; localStorage.setItem("yeokeum.tlview", tlView); render(); }
  if (act === "branch") { const k = el.dataset.k; openBranches.has(k) ? openBranches.delete(k) : openBranches.add(k); render(); }
  if (act === "install" && deferredInstall) { deferredInstall.prompt(); deferredInstall = null; render(); }
  if (act === "notify") askNotify();
  if (act === "speak") speak(db.magazines[0]?.script || "");
  if (act === "follownow" || act === "stopfollow") {
    const iss = db.issues.find((i) => i.key === el.dataset.k); if (!iss) return;
    if (act === "stopfollow") {
      if (!confirm("이 흐름은 새 소식을 그만 찾을까요? 담은 글은 그대로 있어요.")) return;
      iss.stopped = true; bump("neg", issueTags(iss)); save(); render(); toast("그만 따라가요. 비슷한 주제도 덜 골라올게요"); return;
    }
    if (nowState.get(iss.key)?.loading) return;
    iss.stopped = false; bump("pos", issueTags(iss)); nowState.set(iss.key, { loading: true }); save(); render();
    const before = new Set(iss.followUps.map((f) => f.url)); await track(true, iss.key);
    nowState.set(iss.key, { urls: iss.followUps.filter((f) => !before.has(f.url)).map((f) => f.url) });
    render(); prefetchBriefs(iss.key); return;
  }
  if (act === "track") { reshuffle(); render(); scrollTo(0, 0); toast("새 소식 확인 중…"); await track(true); render(); toast("확인했어요"); }
  if (act === "weekly") {
    toast("매거진 만드는 중…");
    try { await buildWeekly(true); render(); toast("완성!"); }
    catch (err) { toast(aiReady() ? "만들지 못했어요" : "config.js에 Supabase를 넣어주세요"); }
  }
});


// ---------- 정보 요약 시트 + AI 묻기 (v12) ----------
// 타임라인에서 후속·관련을 누르면: 이 글 요약 + 이 흐름 요약 → 질문하면 이 흐름 글만 근거로 답
const KIND_KO = { mine: "내가 담음", follow: "후속", related: "관련" };
let infoCtx = null;              // { key, url }
function memoHTML(memos) {
  return (memos || []).map((m) => `<div class="memo">✎ 내 메모 · ${esc(m.text)}</div>`).join("");
}
function weekMemos(week) {
  const since = new Date(week).getTime(), out = [];
  for (const i of db.issues) for (const f of i.followUps) for (const m of f.memos || [])
    if (new Date(m.at).getTime() >= since) out.push({ key: i.key, issue: i.title, title: f.title, text: m.text });
  return out.slice(0, 6);
}
function ctxOf(key, url) {
  const iss = db.issues.find((i) => i.key === key); if (!iss) return null;
  const f = iss.followUps.find((x) => x.url === url); if (!f) return null;
  const docs = [
    ...db.items.filter((x) => x.issueKey === key).map((x) => ({ t: x.createdAt, title: x.title, summary: x.summary || "", kind: "mine" })),
    ...iss.followUps.filter((x) => x !== f).map((x) => ({ t: x.publishedAt, title: cleanTitle(x.title), summary: x.summary || "", kind: kindOf(x) })),
  ].sort((a, b) => (a.t || "").localeCompare(b.t || "")).slice(-20);
  const flow = docs.map((d) => ({ title: d.title, summary: d.summary, kind: d.kind, date: md(d.t) }));
  const target = { title: cleanTitle(f.title), url: f.url, summary: f.summary || "", kind: kindOf(f), date: md(f.publishedAt), points: f.brief?.points || [] };
  return { iss, f, flow, target };
}
const outletOf = (t = "") => (t.match(/\s-\s([^-]{1,20})$/) || [])[1] || "";
function overlayPush() { if (!history.state?.ov) history.pushState({ ov: 1 }, ""); }
function overlayClose() { if (history.state?.ov) history.back(); else closeOverlays(); }
function closeOverlays() { $("#info").hidden = true; $("#ask").hidden = true; infoCtx = null; render(); }
addEventListener("popstate", () => { if (!$("#info").hidden || !$("#ask").hidden) closeOverlays(); });

function openInfo(key, url) {
  const c = ctxOf(key, url); if (!c) return;
  infoCtx = { key, url }; c.f.seen = true; c.f.viewedAt ||= new Date().toISOString(); save();
  overlayPush(); $("#info").hidden = false; drawInfo();
  if (!c.f.brief?.points || c.f.brief.n !== c.flow.length || c.f.brief.v !== BRIEF_V) loadBrief(c);
}
const briefing = new Map();   // url → 진행 중인 요청 (미리 받기와 겹치지 않게)
function loadBrief(c) {
  if (!aiReady()) return Promise.resolve();
  if (!briefing.has(c.f.url)) briefing.set(c.f.url, fetchBrief(c).finally(() => briefing.delete(c.f.url)));
  return briefing.get(c.f.url);
}
// 타임라인을 열면 안 본 후속·관련 3개까지 요약을 미리 받아둠 → 누르면 바로 뜸
const BRIEF_V = 2;   // 요약 방식이 바뀌면 올림 → 예전 요약은 다시 만듦
async function prefetchBriefs(key) {
  const iss = db.issues.find((i) => i.key === key); if (!iss || !aiReady() || !navigator.onLine) return;
  const todo = iss.followUps.filter((f) => !f.brief?.points || f.brief.v !== BRIEF_V)
    .sort((a, b) => (b.taste || 0) - (a.taste || 0) || (b.publishedAt || "").localeCompare(a.publishedAt || "")).slice(0, 3);
  await Promise.all(todo.map((f) => { const c = ctxOf(key, f.url); return c && loadBrief(c); }));
}
async function fetchBrief(c) {
  try {
    const r = await callFn("ask", { mode: "brief", issue: c.iss.title, target: c.target, flow: c.flow });
    c.f.brief = { ...r, v: BRIEF_V, n: c.flow.length, at: new Date().toISOString() }; if (r.url) c.f.realUrl = r.url; save();
  } catch (e) { console.warn(e); c.f.brief = c.f.brief || { failed: true }; }
  if (infoCtx && infoCtx.url === c.f.url) { $("#ask").hidden ? drawInfo() : drawAsk(); }
}
function drawInfo() {
  const c = infoCtx && ctxOf(infoCtx.key, infoCtx.url); if (!c) return;
  const { f, flow } = c, b = f.brief, kind = kindOf(f), outlet = outletOf(f.title);
  const cnt = (k) => flow.filter((d) => d.kind === k).length;
  const loading = !b || (b.v !== BRIEF_V && !b.failed) || (b.n !== flow.length && !b.failed && !b.points);
  const pts = b?.points?.length && b.v === BRIEF_V ? `<ul>${b.points.map((p) => `<li>${esc(p)}</li>`).join("")}</ul>`
    : loading && !f.summary ? `<div class="ld">AI가 읽는 중…</div>`
    : `<p>${esc(f.summary || "요약을 못 만들었어요")}</p>${loading ? `<div class="ld" style="margin-top:6px;font-size:12.5px">AI가 더 정리하는 중…</div>` : ""}`;
  const ctx = b?.context ? `<p>${esc(b.context)}</p>` : loading ? `<div class="ld">흐름을 엮는 중…</div>` : `<p>${esc(c.iss.summary || "")}</p>`;
  const chips = (b?.chips || []).map((q) => `<button data-q="${esc(q)}">${esc(q)}</button>`).join("");
  $("#infoBody").innerHTML = `<div class="grab"></div>
    <div class="imeta"><b>${KIND_KO[kind]}</b> · ${md(f.publishedAt)}${outlet ? ` · ${esc(outlet)}` : ""}${f.taste >= 70 ? `<span class="tq">취향 ${f.taste}%</span>` : ""}</div>
    <div class="itt">${esc(cleanTitle(f.title))}</div>
    <div class="ibox"><div class="k">이 글 요약</div>${pts}</div>
    <div class="ibox"><div class="k">관련 내용 요약 · 이 흐름 ${flow.length}건</div>${ctx}
      <div class="lk">근거: <b>내가 담은 ${cnt("mine")}</b> · 후속 ${cnt("follow")} · 관련 ${cnt("related")}</div></div>
    ${memoHTML(f.memos)}
    ${chips ? `<div class="qchips">${chips}</div>` : ""}
    <form class="qin" id="infoForm"><input id="infoQ" placeholder="이 내용에 대해 물어보기" autocomplete="off" enterkeyhint="send"><button>↑</button></form>
    <a class="iorig" data-orig="1" href="${esc(extHref(f.realUrl || f.url))}" ${IS_ANDROID ? "" : 'target="_blank"'} rel="noopener">원문 열기 ›</a>`;
  $("#infoForm").onsubmit = (e) => { e.preventDefault(); const q = $("#infoQ").value.trim(); if (q) openAsk(q); };
}
$("#info").addEventListener("click", (e) => {
  if (e.target.id === "info") return overlayClose();
  if (e.target.closest("[data-orig]") && infoCtx) { const c = ctxOf(infoCtx.key, infoCtx.url); if (c) { c.f.origAt ||= new Date().toISOString(); save(); } }
  const q = e.target.closest("[data-q]"); if (q) openAsk(q.dataset.q);
});

function openAsk(q) {
  $("#info").hidden = true; $("#ask").hidden = false; drawAsk();
  if (q) sendQ(q);
}
function srcLabel(c, i) {
  if (i === 0) return "이 글";
  const d = c.flow[i - 1]; if (!d) return "";
  return `${d.date} ${d.title.slice(0, 18)}${d.title.length > 18 ? "…" : ""}(${KIND_KO[d.kind]})`;
}
function drawAsk() {
  const c = infoCtx && ctxOf(infoCtx.key, infoCtx.url); if (!c) return;
  const { f } = c, qa = f.qa || [], last = qa[qa.length - 1];
  const chips = (last?.chips?.length ? last.chips : (f.brief?.chips || []).filter((q) => !qa.some((x) => x.q === q)))
    .map((q) => `<button data-q="${esc(q)}">${esc(q)}</button>`).join("");
  $("#ask").innerHTML = `<div class="ask-top"><button class="bk" data-ask="back">‹</button><div>
      <div class="imeta"><b>${KIND_KO[kindOf(f)]}</b>${outletOf(f.title) ? ` · ${esc(outletOf(f.title))}` : ""}</div>
      <div class="tt">${esc(cleanTitle(f.title))}</div></div></div>
    <div class="ask-log" id="askLog">${qa.map((x, n) => `<div class="bq">${esc(x.q)}</div>
      <div class="ba">${x.a == null ? '<span class="ld">이 흐름의 글을 보고 있어요…</span>' : esc(x.a)}
        ${x.src?.length ? `<div class="src2">근거: ${x.src.map(esc).join(" · ")}</div>` : ""}
        ${x.links?.length ? `<div class="src2 ext">${x.links.map((l) => `<a href="${esc(extHref(l.url))}" ${IS_ANDROID ? "" : 'target="_blank"'} rel="noopener">${esc(l.title)} 이동 ›</a>`).join("")}</div>` : ""}
        ${x.a && !x.err ? (x.saved ? `<span class="sv done">✓ 메모로 남겼어요</span>` : `<button class="sv" data-memo="${n}">＋ 흐름에 메모로 남기기</button>`) : ""}</div>`).join("")}</div>
    ${chips ? `<div class="qchips">${chips}</div>` : ""}
    <form class="qin" id="askForm"><input id="askQ" placeholder="${qa.length ? "더 물어보기" : "이 내용에 대해 물어보기"}" autocomplete="off" enterkeyhint="send"><button>↑</button></form>`;
  const log = $("#askLog"); log.scrollTop = log.scrollHeight;
  $("#askForm").onsubmit = (e) => { e.preventDefault(); const q = $("#askQ").value.trim(); if (q) sendQ(q); };
}
$("#ask").addEventListener("click", (e) => {
  const el = e.target.closest("[data-ask],[data-q],[data-memo]"); if (!el) return;
  if (el.dataset.ask === "back") return overlayClose();
  if (el.dataset.q) return sendQ(el.dataset.q);
  if (el.dataset.memo != null) {
    const c = ctxOf(infoCtx.key, infoCtx.url), x = c?.f.qa?.[+el.dataset.memo]; if (!x) return;
    c.f.memos = [...(c.f.memos || []), { text: x.memo || x.q, q: x.q, at: new Date().toISOString() }];
    x.saved = true; save(); drawAsk(); toast("흐름에 메모로 남겼어요");
  }
});
function drawLive(x) {
  if ($("#ask").hidden) return;
  const bas = document.querySelectorAll("#askLog .ba"), b = bas[bas.length - 1];
  if (!b) return;
  b.textContent = x.a || "";
  const log = $("#askLog"); log.scrollTop = log.scrollHeight;
}
let asking = false;
async function sendQ(q) {
  const c = infoCtx && ctxOf(infoCtx.key, infoCtx.url); if (!c || asking) return;
  if (!aiReady() || !navigator.onLine) { toast("인터넷에 연결되면 물어볼 수 있어요"); return; }
  const f = c.f; f.qa = f.qa || [];
  const x = { q, a: null, at: new Date().toISOString() }; f.qa.push(x); asking = true; drawAsk();
  sig().asks = [...sig().asks, { q, at: x.at }].slice(-20);
  try {
    const r = await fetch(`${CFG.SUPABASE_URL}/functions/v1/ask`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${CFG.SUPABASE_ANON_KEY}`, apikey: CFG.SUPABASE_ANON_KEY, "x-yeokeum-code": localStorage.getItem("yeokeum.code") || "" },
      body: JSON.stringify({ mode: "ask_stream", issue: c.iss.title, target: c.target, flow: c.flow, question: q,
        history: f.qa.filter((y) => y !== x && y.a && !y.err).map((y) => ({ q: y.q, a: y.a })) }),
    });
    if (!r.ok || !r.body) throw new Error("ask " + r.status);
    // 글자가 오는 대로 바로 보여주기
    const rd = r.body.getReader(), dec = new TextDecoder(); let full = "", last = 0;
    while (true) {
      const { done, value } = await rd.read(); if (done) break;
      full += dec.decode(value, { stream: true });
      x.a = stripMd(full.split("<<META>>")[0]).trim() || null;
      if (Date.now() - last > 60) { last = Date.now(); drawLive(x); }
    }
    const [ans, meta = ""] = full.split("<<META>>");
    const inline = [...ans.matchAll(/\[([^\]]{1,40})\]\((https?:[^)]+)\)/g)].map((m) => ({ title: m[1], url: m[2] }));
    x.a = stripMd(ans).trim() || "답을 만들지 못했어요.";
    let m = {}; try { m = JSON.parse((meta.match(/\{[\s\S]*\}/) || ["{}"])[0]); } catch { /* 메타 없음 */ }
    x.memo = String(m.memo || "").slice(0, 60); x.chips = (m.chips || []).slice(0, 2).map(String);
    const ls = [...(Array.isArray(m.links) ? m.links : []), ...inline].filter((l) => /^https?:/.test(l?.url || ""));
    x.links = ls.filter((l, i) => ls.findIndex((y) => y.url === l.url) === i).slice(0, 3)
      .map((l) => ({ title: String(l.title || new URL(l.url).hostname).slice(0, 24), url: l.url }));
    x.src = (m.sources || []).map(Number).filter((i) => i >= 0 && i <= c.flow.length).slice(0, 3).map((i) => srcLabel(c, i)).filter(Boolean);
  } catch (e) { console.warn(e); x.a = "답을 못 받아왔어요. 잠시 뒤 다시 물어봐 주세요."; x.err = true; }
  asking = false;
  f.qa = f.qa.filter((y) => !y.err || y === x).slice(-20); save();
  if (infoCtx && infoCtx.url === f.url && !$("#ask").hidden) drawAsk();
}

// 바깥 브라우저(크롬 앱)에서 따로 열기: 엮음과 나란히 쓰도록 (그녀 요청 2026-12-12). 안드로이드는 intent로 크롬 앱을 띄움
const IS_ANDROID = /Android/i.test(navigator.userAgent);
const extHref = (u) => IS_ANDROID && /^https?:\/\//.test(u)
  ? `intent://${u.replace(/^https?:\/\//, "")}#Intent;scheme=${u.startsWith("https") ? "https" : "http"};action=android.intent.action.VIEW;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(u)};end`
  : u;
const stripMd = (t) => t.replace(/\s*\[([^\]]{1,40})\]\((https?:[^)]+)\)/g, "")
  .replace(/원글 외부 정보입니다\.?\s*(에|의)\s*따르면\s*,?/g, "원글 외부 정보입니다. ");   // 답 속 [출처](url)는 아래 링크로

// ---------- 시작 ----------
if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js", { updateViaCache: "none" });
{
  const t = new URLSearchParams(location.search).get("tab");
  if (["library", "issues", "magazine", "today"].includes(t)) tab = t;
}
handleShareParams();
render();
enrich();
document.addEventListener("visibilitychange", () => { if (!document.hidden) enrich(); });
addEventListener("online", enrich);
setTimeout(() => prepareAudio(db.magazines[0]?.script), 3000);
navigator.storage?.persist?.();   // 크롬이 저장 공간을 함부로 비우지 않게
if (!SYNC()) setTimeout(showSyncAsk, 1200);
else if (SYNC() === "on") syncSoon();
