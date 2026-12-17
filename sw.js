// 由 tools/build.py 填入版本與檔案清單
const VERSION = "6ec9f255ff27";
const SHELL = ["./", "app.js", "data/manifest.bin", "data/meta.json", "fx.js", "gift.js", "icon-180.png", "icon-512.png", "index.html", "manifest.webmanifest", "schedule.js", "style.css"];
const SHELL_CACHE = `shell-${VERSION}`;
const MEDIA_CACHE = "media-v1"; // 媒體檔名跟著內容變，所以可以一直沿用

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const shell = await caches.open(SHELL_CACHE);
    await shell.addAll(SHELL.map((u) => new Request(u, { cache: "reload" })));
    // 照片、聲音、影片由 app.js 下載（畫面上要顯示進度）
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith("shell-") && key !== SHELL_CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== location.origin) return;
  if (url.pathname.includes("/data/m/")) {
    event.respondWith((async () => {
      const media = await caches.open(MEDIA_CACHE);
      const hit = await media.match(event.request);
      if (hit) return hit;
      const res = await fetch(event.request);
      if (res.ok) await media.put(event.request, res.clone());
      return res;
    })());
    return;
  }
  // 其他檔案：先連網（拿得到更新），連不上或太慢就用快取
  event.respondWith((async () => {
    const shell = await caches.open(SHELL_CACHE);
    const cached = await shell.match(event.request, { ignoreSearch: true });
    try {
      const res = await Promise.race([
        fetch(event.request, { cache: "no-cache" }),
        new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 3500)),
      ]);
      if (!res.ok) throw new Error("bad status");
      await shell.put(event.request, res.clone());
      return res;
    } catch (err) {
      if (cached) return cached;
      throw err;
    }
  })());
});
