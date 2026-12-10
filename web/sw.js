// 엮음 서비스 워커: 앱 껍데기 캐시 + 알림 클릭 처리
const CACHE = "yeokeum-v18";
// 하위 경로(GitHub Pages /yeokeum/)에서도 동작하도록 상대 경로
const SHELL = [
  "./", "index.html", "style.css", "app.js", "config.js", "manifest.webmanifest",
  "icons/icon-192.png", "icons/icon-512.png", "icons/mascot.png",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE && k !== "yeokeum-tts").map((k) => caches.delete(k))))
  );
  self.clients.claim();
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== location.origin) return;
  // 공유로 열린 /?url=... 도 앱 껍데기로 응답
  if (req.mode === "navigate") {
    e.respondWith(fetch(req).catch(() => caches.match("index.html")));
    return;
  }
  // 네트워크 우선: 새 배포가 바로 반영되고, 오프라인일 때만 캐시 사용
  e.respondWith(
    fetch(req).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy));
      return res;
    }).catch(() => caches.match(req))
  );
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const target = e.notification.data?.url || "./";
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const c of list) { c.navigate(target); return c.focus(); }
      return self.clients.openWindow(target);
    })
  );
});

// 서버(Web Push)에서 온 알림: 밤 10시 '오늘 엮음'
self.addEventListener("push", (e) => {
  let m = {};
  try { m = e.data ? e.data.json() : {}; } catch { m = { body: e.data?.text() }; }
  e.waitUntil(self.registration.showNotification(m.title || "오늘 엮음", {
    body: m.body || "", icon: "icons/icon-192.png", badge: "icons/icon-192.png",
    tag: "yeokeum-today", data: { url: m.url || "./?tab=today" },
  }));
});
