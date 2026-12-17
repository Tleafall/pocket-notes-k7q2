"use strict";
(() => {
  const S = window.Schedule;
  const FX = window.FX;
  const root = document.getElementById("app");
  const WEEK = "日一二三四五六";
  const SERIES_EMOJI = { "睡不著系列": "🌙", "好想你系列": "💌", "好累系列": "🫧", "想聽你聲音系列": "🎧", "睡不著・想我的時候": "💌" };

  let meta, key, data, state;
  let tab = "boxes";
  let selected = null; // 拼圖：目前拿在手上的碎片
  let devOffset = 0;
  let enter = null; // 下一次畫面要用哪種進場（只有真的換頁才設定，用過就清掉）
  let justPlaced = null, celebrate = null; // 剛放好的碎片、剛湊滿的那張

  const now = () => new Date(Date.now() + devOffset);
  const storeKey = () => (meta.dev ? "blindbox-dev" : "blindbox");

  // ---------- 小工具 ----------
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "style") el.style.cssText = v;
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const c of children.flat()) if (c !== null && c !== undefined && c !== false) el.append(c);
    return el;
  }
  function show(...nodes) {
    root.replaceChildren(...nodes.flat().filter(Boolean));
  }
  const hex = (s) => new Uint8Array(s.match(/../g).map((x) => parseInt(x, 16)));
  function fmtTime(t) {
    return `${t.getMonth() + 1}/${t.getDate()}（${WEEK[t.getDay()]}）${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`;
  }

  // ---------- 儲存 ----------
  function loadState() {
    let s = {};
    try { s = JSON.parse(localStorage.getItem(storeKey())) || {}; } catch (_) { /* 壞掉就從頭 */ }
    state = { opened: {}, placed: {}, redeemed: {}, answers: {}, done: {}, locks: {}, paused: false, ...s };
  }
  const save = () => localStorage.setItem(storeKey(), JSON.stringify(state));

  function idb(mode, fn) {
    return new Promise((resolve, reject) => {
      const open = indexedDB.open(storeKey(), 1);
      open.onupgradeneeded = () => open.result.createObjectStore("k");
      open.onerror = () => reject(open.error);
      open.onsuccess = () => {
        const tx = open.result.transaction("k", mode);
        const req = fn(tx.objectStore("k"));
        tx.oncomplete = () => { open.result.close(); resolve(req.result); };
        tx.onerror = () => reject(tx.error);
      };
    });
  }

  // ---------- 解密 ----------
  async function deriveKey(password) {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password.normalize("NFKC").toLowerCase().replace(/\s+/g, "")), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey(
      { name: "PBKDF2", salt: hex(meta.salt), iterations: meta.iterations, hash: "SHA-256" },
      base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
  }
  async function fetchDecrypt(path, k) {
    const res = await fetch(path);
    if (!res.ok) throw new Error("fetch " + res.status);
    const buf = await res.arrayBuffer();
    return crypto.subtle.decrypt({ name: "AES-GCM", iv: buf.slice(0, 12) }, k, buf.slice(12));
  }
  const loadManifest = async (k) => JSON.parse(new TextDecoder().decode(await fetchDecrypt("data/manifest.bin", k)));
  const urlCache = new Map(); // 每個檔案只解密一次
  function mediaUrl(m) {
    if (!urlCache.has(m.file)) {
      const job = fetchDecrypt(m.file, key).then((plain) => URL.createObjectURL(new Blob([plain], { type: m.mime })));
      job.catch(() => urlCache.delete(m.file));
      urlCache.set(m.file, job);
    }
    return urlCache.get(m.file);
  }

  // ---------- 離線下載 ----------
  // 把照片、聲音、影片存進手機，畫面上顯示進度；缺的下次打開會再抓
  const offline = { have: 0, total: 0, busy: false };
  const mediaFiles = () => [...new Set([
    ...data.boxes.flatMap((b) => [b.image && b.image.file, b.audio && b.audio.file, b.video && b.video.file, b.video && b.video.poster]),
    ...data.puzzles.map((z) => z.image.file),
  ].filter(Boolean))];
  function offlineText() {
    const { have, total, busy } = offline;
    if (!total) return "";
    if (have >= total) return `✓ 都存進手機了（${have}/${total}），沒網路也打得開`;
    return busy ? `正在收進手機 ${have}/${total}，先不要關掉` : `還有 ${total - have} 個沒存好（${have}/${total}）`;
  }
  function paintOffline() {
    root.querySelectorAll(".offline").forEach((el) => {
      el.querySelector("span").textContent = offlineText();
      el.querySelector("button").hidden = offline.busy || offline.have >= offline.total;
    });
  }
  async function syncMedia() {
    if (offline.busy || !window.caches) return;
    offline.busy = true;
    try {
      const cache = await caches.open("media-v1");
      const files = mediaFiles();
      const missing = [];
      for (const f of files) if (!(await cache.match(f))) missing.push(f);
      offline.total = files.length; offline.have = files.length - missing.length;
      paintOffline();
      for (const f of missing) {
        try { await cache.add(f); offline.have++; paintOffline(); } catch (_) { /* 下次再抓 */ }
      }
    } catch (_) { /* 這支手機不給存就算了，有網路一樣能看 */ }
    offline.busy = false;
    paintOffline();
  }
  // onlyMissing：都存好了就不佔首頁的位置
  function offlineNote(onlyMissing) {
    if (onlyMissing && (!offline.total || offline.have >= offline.total)) return null;
    const el = h("p", { class: "offline muted center" }, h("span", {}, offlineText()),
      h("button", { class: "link", onclick: syncMedia }, "再試一次"));
    el.querySelector("button").hidden = offline.busy || offline.have >= offline.total;
    return el;
  }

  // ---------- 啟動 ----------
  async function boot() {
    const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
    try {
      meta = await (await fetch("data/meta.json")).json();
    } catch (_) {
      return show(h("div", { class: "screen" }, h("p", {}, "現在連不上，等一下再打開看看。"),
        h("button", { class: "btn", onclick: () => location.reload() }, "再試一次")));
    }
    if (!window.isSecureContext || !crypto.subtle) return show(h("p", { class: "center" }, "需要用 https 開啟。"));
    if (isIOS && !navigator.standalone && !meta.dev) return safariScreen();
    if ("serviceWorker" in navigator && !meta.dev) navigator.serviceWorker.register("sw.js").catch(() => {});
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
    // 只有預覽版可以跳時間
    if (meta.dev) { try { devOffset = Number(sessionStorage.getItem("dev-offset")) || 0; } catch (_) { devOffset = 0; } }
    loadState();
    try {
      const saved = await idb("readonly", (s) => s.get("key"));
      if (saved) { data = await loadManifest(saved); key = saved; }
    } catch (_) { /* 密碼換過或讀不到：重新輸入 */ }
    if (!data) return passwordScreen();
    render();
    syncMedia();
  }

  function safariScreen() {
    show(h("div", { class: "screen" }, giftBox("gift"),
      h("h1", {}, "請從主畫面打開"),
      h("p", { class: "muted" }, "回到手機主畫面，點那個 🎁 圖示。")));
  }

  function passwordScreen() {
    // 用一般文字欄：iPhone 的密碼欄叫不出中文鍵盤
    const input = h("input", { type: "text", autocomplete: "off", autocapitalize: "off", autocorrect: "off", spellcheck: "false", placeholder: "密碼" });
    const msg = h("p", { class: "muted" });
    const btn = h("button", { class: "btn", type: "submit" }, "解鎖");
    const form = h("form", {
      class: "screen", onsubmit: async (e) => {
        e.preventDefault();
        btn.disabled = true; msg.textContent = "解鎖中…";
        try {
          const k = await deriveKey(input.value);
          data = await loadManifest(k);
          key = k;
          try { await idb("readwrite", (s) => s.put(k, "key")); } catch (_) { /* 下次再輸入一次 */ }
          render();
          syncMedia();
        } catch (_) {
          btn.disabled = false; msg.textContent = "打不開，密碼可能不對。";
        }
      },
    }, giftBox("gift"), h("h1", {}, "輸入密碼"),
    meta.hint ? h("p", { class: "muted" }, `提示：${meta.hint}`) : null, input, btn, msg);
    show(form);
  }

  // ---------- 畫面 ----------
  function render() {
    window.scrollTo(0, 0);
    const cfg = data.config;
    if (!S.isStarted(cfg, now())) return lockedScreen();
    if (state.paused) return pausedScreen();
    const view = { boxes: boxesTab, puzzle: puzzleTab, wish: wishTab, memory: memoryTab, settings: settingsTab }[tab];
    const nodes = [view()].flat();
    if (enter) nodes[0].classList.add(`enter-${enter}`);
    enter = null;
    show(nodes, tabBar(), meta.dev && devBar());
  }
  // 從盒子、轉盤這類畫面回到分頁
  function goBack() {
    enter = "back";
    render();
  }

  function lockedScreen() {
    const start = S.startTime(data.config);
    const count = h("p", { class: "countdown" });
    const tick = () => {
      if (!count.isConnected) return;
      let s = Math.max(0, Math.floor((start - now()) / 1000));
      if (s === 0) return render();
      const d = Math.floor(s / 86400); s %= 86400;
      const p = (n) => String(n).padStart(2, "0");
      count.textContent = `${d ? d + " 天 " : ""}${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`;
      setTimeout(tick, 1000);
    };
    show(h("div", { class: "screen" }, giftBox("gift wiggle showy"),
      h("h1", {}, "還不能打開喔"),
      h("p", {}, `${start.getMonth() + 1}/${start.getDate()} 晚上 ${((start.getHours() + 11) % 12) + 1}:${String(start.getMinutes()).padStart(2, "0")} 才能打開`),
      count, offlineNote(false)), meta.dev && devBar());
    tick();
  }

  function pausedScreen() {
    show(h("div", { class: "screen" }, h("div", { class: "big-emoji" }, "🤍"),
      h("h1", {}, "先休息一下"),
      h("p", { class: "muted" }, "盒子都會幫妳留著。想回來的時候再按。"),
      h("button", { class: "btn", onclick: () => { state.paused = false; save(); render(); } }, "我回來了")),
      meta.dev && devBar());
  }

  const giftBox = (cls, skin) => window.Gift.make(cls, skin);

  const TABS = ["boxes", "puzzle", "wish", "memory", "settings"];
  function tabBar() {
    const bag = bagPieces().length;
    const item = (id, icon, label, badge) => h("button", {
      class: "tab" + (tab === id ? " on" : ""),
      onclick: () => {
        if (id !== tab) enter = TABS.indexOf(id) > TABS.indexOf(tab) ? "left" : "right";
        tab = id; selected = null; render();
      },
    }, h("span", {}, icon), h("small", {}, label), badge ? h("b", {}, String(badge)) : null);
    const asks = data.boxes.some((b) => b.type === "提問");
    return h("nav", {}, item("boxes", "🎁", "盒子"), item("puzzle", "🧩", "拼圖冊", bag), asks && item("wish", "🎡", "一起做"), item("memory", "📔", "回憶"), item("settings", "⚙️", "設定"));
  }

  const boxTitle = (box) => box.kind === "special" ? box.name : box.kind === "weekend" ? "給週末的妳" : box.series;

  // 顯眼程度：節日盒 > 週四語音盒 > 入伍第一天
  function tierClass(box) {
    if (box.kind === "special") return box.name === "入伍夜" ? "tier-first" : "tier-holiday gold";
    return box.voice ? "tier-voice" : "";
  }
  const tierLabel = { "tier-first": "第一盒", "tier-holiday gold": "🎉 節日", "tier-voice": "🎙️ 有我的聲音" };

  function boxButton(box, label, extraClass) {
    return h("button", {
      class: `boxbtn s-${seriesClass(box)} ${extraClass || ""}`,
      onclick: (e) => unboxScreen(box, e.currentTarget.querySelector(".gift").getBoundingClientRect()),
    },
      tierLabel[extraClass] ? h("em", { class: "chip" }, tierLabel[extraClass]) : null,
      giftBox("gift small", seriesClass(box)), h("span", {}, label));
  }
  function seriesClass(box) {
    if (box.kind === "special") return "special";
    return { "新訓系列": "boot", "前半系列": "first", "後半系列": "second" }[box.series] || box.kind;
  }

  function boxesTab() {
    const cfg = data.config, boxes = data.boxes, t = now();
    const daily = S.daily(cfg, boxes, state.opened, t);
    const specials = S.specials(cfg, boxes, state.opened, t);
    const moods = S.mood(cfg, boxes, state.opened, t);
    const wk = S.weekend(cfg, boxes, state.opened, t);

    const today = h("section", {}, h("h2", {}, daily.free ? "全部都開放了" : "今天的盒子"));
    const shelf = h("div", { class: "shelf" });
    specials.forEach((b) => shelf.append(boxButton(b, b.name, tierClass(b))));
    // 累積的盒子各自顯示，想先開哪一個都可以（有聲音的那盒會一直跳）
    daily.queue.slice(0, 3).forEach((b) => shelf.append(boxButton(b, b.voice ? "拆開聽聽" : "拆開我", tierClass(b))));
    if (shelf.childElementCount) today.append(shelf);
    else {
      today.append(h("div", { class: "empty" },
        h("p", {}, daily.free ? "每一盒都被妳打開了 🤍" : "現在沒有新盒子"),
        daily.next ? h("p", { class: "muted" }, `下一盒：${fmtTime(daily.next)}`) : null));
    }

    const parts = [h("header", {}, h("h1", {}, "給妳的盒子")), offlineNote(true), today].filter(Boolean);

    if (wk.left > 0 && wk.begun && (wk.isWeekend || wk.free)) {
      parts.push(h("section", {}, h("h2", {}, "週末"),
        h("button", {
          class: "row weekend", disabled: !wk.next, onclick: (e) => unboxScreen(wk.next, e.currentTarget.querySelector(".ico").getBoundingClientRect()),
        }, h("span", { class: "ico" }, "🏠"),
          h("span", { class: "grow" }, h("strong", {}, wk.free ? "週末的盒子" : "這週他沒回來"),
            h("small", {}, wk.next ? `還剩 ${wk.left} 盒` : `這個週末開過了・還剩 ${wk.left} 盒`)))));
    }

    const moodList = h("section", {}, h("h2", {}, "想要的時候開"));
    moods.forEach((m) => moodList.append(h("button", {
      class: "row", disabled: !m.next, onclick: (e) => unboxScreen(m.next, e.currentTarget.querySelector(".ico").getBoundingClientRect()),
    }, h("span", { class: "ico" }, SERIES_EMOJI[m.series] || "🎁"),
      h("span", { class: "grow" }, h("strong", {}, m.series),
        h("small", {}, m.left === 0 ? "開完了" : m.next ? `還剩 ${m.left} 盒` : `今天開過了・還剩 ${m.left} 盒`)))));
    const heard = boxes.filter((b) => b.kind === "mood" && b.id in state.opened);
    if (heard.length) moodList.append(h("button", { class: "btn ghost", onclick: () => replayScreen(heard) }, `再聽一次開過的（${heard.length}）`));
    parts.push(moodList, todayButton());
    return h("div", { class: "page" }, parts);
  }

  // ---------- 開盒 ----------
  async function unboxScreen(box, from) {
    window.scrollTo(0, 0);
    const btn = h("button", { class: "btn", disabled: true }, "準備中…");
    const gift = giftBox("gift", seriesClass(box));
    const stage = h("div", { class: "stage" }, h("div", { class: "rays" }), gift);
    const back = h("button", { class: "link", onclick: goBack }, "← 先不開");
    const screen = h("div", { class: `screen unbox s-${seriesClass(box)} ${tierClass(box)}` }, back, stage,
      h("p", { class: "muted" }, boxTitle(box)), btn);
    show(screen);
    if (from && !FX.reduced()) {
      // 從剛剛點的位置放大到畫面中央
      const to = stage.getBoundingClientRect();
      const dx = from.left + from.width / 2 - (to.left + to.width / 2);
      const dy = from.top + from.height / 2 - (to.top + to.height / 2);
      stage.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${from.width / to.width})` }, { transform: "none" }],
        { duration: 380, easing: "cubic-bezier(.2,.8,.3,1)" });
    }
    let media;
    try {
      media = await loadMedia(box); // 先解密好，點下去才能馬上播放聲音
    } catch (_) {
      btn.textContent = "讀不到，點我重試"; btn.disabled = false;
      btn.onclick = () => unboxScreen(box);
      return;
    }
    if (!screen.isConnected) return;
    btn.disabled = false; btn.textContent = "拆開";
    btn.onclick = () => {
      if (!S.openable(data.config, data.boxes, state.opened, now()).has(box.id)) return render();
      btn.disabled = true; back.disabled = true;
      state.opened[box.id] = now().getTime();
      save();
      playOpening(box, media, screen, stage, gift);
    };
  }

  // 開盒演出。一般盒約 1 秒；特別盒長一點；隱藏款畫面會暗下來。演出中點一下可以跳過。
  function playOpening(box, media, screen, stage, gift) {
    const calm = FX.reduced();
    const grand = box.hidden ? 2 : box.kind === "special" ? 1 : 0;
    const openAt = calm ? 0 : [600, 850, 1300][grand];
    const doneAt = calm ? 300 : openAt + [550, 800, 1200][grand];
    const audio = media.audio ? new Audio(media.audio) : null;
    // iPhone 規定聲音要在點擊當下啟動。大場面先啟動再暫停，揭曉時才接著播
    const holdVoice = grand > 0 && !calm;
    if (audio) { audio.play().catch(() => {}); if (holdVoice) audio.pause(); }

    let veil = null;
    if (grand === 2 && !calm) {
      veil = h("div", { class: "veil" });
      document.body.append(veil);
      screen.classList.add("spotlight");
    }
    gift.style.setProperty("--charge", `${openAt}ms`);
    screen.classList.add("going"); // 演出中把按鈕藏起來
    gift.classList.add("shaking");
    if (grand) gift.classList.add("radiant");

    const colors = grand ? ["#ffd966", "#f4c542", "#fff1b8", "#e85d75"]
      : [getComputedStyle(screen).getPropertyValue("--box").trim() || FX.colors[0], ...FX.colors];
    const pop = () => {
      if (!screen.isConnected) return;
      gift.classList.add("open");
      const [x, y] = FX.centerOf(gift);
      FX.ring(x, y, grand ? "#ffd966" : "#ffd3de");
      FX.burst(x, y, { colors, count: [24, 36, 52][grand], spread: [140, 170, 200][grand] });
      if (grand) stage.classList.add("shine");
      if (grand === 2) {
        FX.rain({ colors, count: 30 });
        screen.append(h("p", { class: "hidden-flash" }, "✨ 隱藏款 ✨"));
      }
    };
    let finished = false;
    const timers = [];
    // 隱藏款：晃到一半整個盒子變成鎏金（按下「拆開」之後才變，不會事先洩漏）
    if (grand === 2) timers.push(setTimeout(() => window.Gift.gild(gift), openAt * 0.45));
    const reveal = () => {
      if (finished) return;
      finished = true;
      timers.forEach(clearTimeout);
      if (veil) { veil.classList.add("gone"); setTimeout(() => veil.remove(), 500); }
      contentScreen(box, media, audio, true);
      if (audio && holdVoice) audio.play().catch(() => {});
    };
    timers.push(setTimeout(pop, openAt), setTimeout(reveal, doneAt));
    // 等這次點擊結束才開始聽，不然按「拆開」本身就會跳過
    setTimeout(() => screen.addEventListener("click", reveal), 0);
  }

  async function loadMedia(box) {
    const media = {};
    if (box.image) media.image = await mediaUrl(box.image);
    if (box.audio) media.audio = await mediaUrl(box.audio);
    if (box.video) {
      media.video = await mediaUrl(box.video);
      media.poster = await mediaUrl({ file: box.video.poster, mime: "image/jpeg" });
    }
    if (box.drop) {
      const z = puzzle(box.drop.p);
      media.drop = await mediaUrl(z.image);
    }
    return media;
  }

  function contentScreen(box, media, audio, fresh) {
    const body = h("article", { class: `card s-${seriesClass(box)}${fresh ? " flip" : ""}` });
    if (box.hidden) body.append(h("p", { class: "tag" }, "✨ 隱藏款"));
    if (box.game === "choice") body.append(choiceGame(box));
    else if (box.game === "scratch") body.append(scratchGame(box, media));
    else if (box.game === "swap") body.append(swapGame(box, media));
    else if (box.game === "zoom") body.append(zoomGame(box, media));
    else if (box.game === "sound") body.append(soundGame(box, media, audio));
    else if (box.game === "heart") body.append(heartGame(box));
    else if (box.game === "truth") body.append(truthGame(box));
    else if (box.type === "提問") body.append(questionCard(box));
    else {
      if (media.video) body.append(videoPlayer(box, media));
      if (media.image) body.append(h("img", { src: media.image, alt: "" }));
      if (media.audio) body.append(h("div", { class: "big-emoji" }, "🎙️"), voiceButton(media, audio));
      if (box.text) body.append(h("p", { class: box.type === "長信" ? "letter" : "words" }, box.text));
    }

    const parts = [h("h2", { class: "center" }, boxTitle(box)), body];
    if (fresh && box.drop) parts.push(dropCard(box.drop, media.drop));
    if (box.type !== "提問") parts.push(replyButton(box)); // 提問盒的按鈕在卡片裡，會帶上她的答案
    parts.push(h("button", { class: "btn ghost", onclick: () => { stopAudio(); goBack(); } }, "收好"));
    show(h("div", { class: "page" }, parts));
    window.scrollTo(0, 0);
    const piece = fresh && root.querySelector(".drop .piece");
    if (piece) setTimeout(() => { if (piece.isConnected) FX.burst(...FX.centerOf(piece), { count: 10, spread: 60 }); }, 750);
  }

  let screenAudio = null;
  function stopAudio() {
    if (screenAudio) screenAudio.pause();
    screenAudio = null;
  }

  function voiceButton(media, audio) {
    const player = audio || new Audio(media.audio);
    const btn = h("button", { class: "btn voice" }, "▶ 播放");
    const bar = h("input", { type: "range", class: "seek", min: "0", max: "1000", value: "0", "aria-label": "播放進度" });
    const time = h("small", { class: "muted" });
    const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
    const sync = () => {
      const d = player.duration, known = Number.isFinite(d) && d > 0;
      btn.textContent = player.paused ? "▶ 播放" : "⏸ 暫停";
      bar.hidden = !known;
      if (known) bar.value = String(Math.round((player.currentTime / d) * 1000));
      time.textContent = known ? `${clock(player.currentTime)} / ${clock(d)}` : clock(player.currentTime || 0);
    };
    ["play", "pause", "ended", "timeupdate", "loadedmetadata", "durationchange"].forEach((e) => player.addEventListener(e, sync));
    bar.addEventListener("input", () => { player.currentTime = (bar.value / 1000) * player.duration; });
    btn.onclick = () => { if (player.paused) player.play().catch(() => {}); else player.pause(); };
    sync();
    screenAudio = player;
    return h("div", { class: "player" }, btn, bar, time);
  }

  function videoPlayer(box, media) {
    const video = h("video", {
      src: media.video, poster: media.poster, controls: true, playsinline: true, "webkit-playsinline": true,
      preload: "metadata", class: "movie", style: `aspect-ratio:${box.video.w}/${box.video.h}`,
    });
    screenAudio = video; // 按「收好」時一起停掉
    return video;
  }

  function lineLink(message, label) {
    const base = data.config.replyUrl;
    if (!base) return null;
    return h("a", { class: "btn line", href: base + encodeURIComponent(message), target: "_blank", rel: "noopener noreferrer" }, label);
  }
  const typeIcon = (b) => b.video ? "🎬" : b.type === "提問" ? "💭" : b.type === "照片" ? "📷" : b.type.startsWith("語音") ? "🎙️"
    : b.type === "長信" ? "✉️" : b.type === "小遊戲" ? "🎮" : "💬";
  // 讓他在營區看到訊息就知道是哪一盒：盒號、打開日期、系列、類型和開頭幾個字
  const boxKind = (box) => box.kind === "special" ? `特別日：${box.name}` : box.kind === "mood" ? box.series : "週三盒";
  const clock = (t) => `${t.getMonth() + 1}/${t.getDate()}（${WEEK[t.getDay()]}）${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`;
  const boxLine = (box) => `${typeIcon(box)} ${box.video ? "影片" : box.type}｜${box.topic || box.tag}`;
  function boxMessage(box) {
    return `🎁 她打開了第 ${box.id} 盒（${boxKind(box)}）\n📅 ${clock(new Date(state.opened[box.id]))}\n${boxLine(box)}\n`;
  }
  const replyButton = (box) => lineLink(`${boxMessage(box)}\n`, "用 LINE 回你一句");
  function todayButton() {
    const today = S.dayKey(now());
    const list = data.boxes.filter((b) => b.id in state.opened && S.dayKey(new Date(state.opened[b.id])) === today)
      .sort((a, b) => state.opened[a.id] - state.opened[b.id]);
    if (!list.length) return null;
    return lineLink(`🎁 她今天開了 ${list.length} 盒\n${list.map((b) => `第 ${b.id} 盒（${boxKind(b)}）${clock(new Date(state.opened[b.id])).split("）")[1]} ${boxLine(b)}`).join("\n")}\n\n`,
      `用 LINE 告訴他今天開的（${list.length} 盒）`);
  }

  function dropCard(drop, url) {
    const z = puzzle(drop.p);
    const whole = z.cols * z.rows === 1;
    return h("div", { class: "drop" },
      pieceEl(z, drop.i, url, "piece pop"),
      h("div", {}, h("strong", {}, whole ? "🌟 幸運！掉了一整張照片" : "掉落一片碎片"),
        h("small", {}, "已經放進拼圖冊的碎片袋")));
  }

  // ---------- 小遊戲 ----------
  function choiceGame(box) {
    const wrap = h("div", { class: "game" });
    let i = 0, score = 0;
    const ask = () => {
      const q = box.questions[i];
      const result = h("div", {});
      const buttons = ["A", "B"].map((letter) => h("button", {
        class: "choice", onclick: (e) => {
          buttons.forEach((b) => { b.disabled = true; });
          const right = letter === q.answer;
          if (right) score++;
          e.currentTarget.classList.add(right ? "right" : "wrong");
          result.append(h("p", {}, right ? "答對了！" : `猜錯了，我會選「${q.answer === "A" ? q.a : q.b}」`),
            h("button", { class: "btn", onclick: () => { i++; if (i < box.questions.length) ask(); else done(); } },
              i + 1 < box.questions.length ? "下一題" : "看結果"));
        },
      }, letter === "A" ? q.a : q.b));
      wrap.replaceChildren(h("p", { class: "muted" }, `猜猜我會選哪個（${i + 1}／${box.questions.length}）`),
        h("p", { class: "words" }, q.q), ...buttons, result);
    };
    const done = () => wrap.replaceChildren(h("div", { class: "big-emoji" }, "💞"),
      h("p", { class: "words" }, `妳猜中 ${score}／${box.questions.length} 題`),
      box.text ? h("p", { class: "words" }, box.text) : "");
    ask();
    return wrap;
  }

  function scratchGame(box, media) {
    const under = h("div", { class: "under" },
      media.image ? h("img", { src: media.image, alt: "" }) : null,
      box.text ? h("p", { class: "words" }, box.text) : null);
    const canvas = h("canvas", {});
    const holder = h("div", { class: "scratch" }, under, canvas);
    const reveal = () => { canvas.remove(); skip.remove(); };
    const skip = h("button", { class: "link", onclick: reveal }, "直接看");
    requestAnimationFrame(function setup() {
      const w = holder.clientWidth, ht = holder.clientHeight;
      if (!w || !ht) return holder.isConnected ? requestAnimationFrame(setup) : null;
      canvas.width = w; canvas.height = ht;
      const g = canvas.getContext("2d");
      g.fillStyle = "#c9c3cf"; g.fillRect(0, 0, w, ht);
      g.fillStyle = "#6b6272"; g.font = "bold 20px sans-serif"; g.textAlign = "center";
      g.fillText("用手指刮開 ✨", w / 2, ht / 2);
      g.globalCompositeOperation = "destination-out";
      g.lineWidth = 44; g.lineCap = "round"; g.lineJoin = "round";
      let last = null;
      const point = (e) => {
        const r = canvas.getBoundingClientRect();
        return [(e.clientX - r.left) * (w / r.width), (e.clientY - r.top) * (ht / r.height)];
      };
      const stroke = (to) => { g.beginPath(); g.moveTo(...last); g.lineTo(...to); g.stroke(); last = to; };
      canvas.onpointerdown = (e) => { canvas.setPointerCapture(e.pointerId); last = point(e); stroke([last[0] + 0.1, last[1]]); };
      canvas.onpointermove = (e) => { if (last) stroke(point(e)); };
      canvas.onpointerup = canvas.onpointercancel = () => {
        last = null;
        const px = g.getImageData(0, 0, w, ht).data;
        let clear = 0, total = 0;
        for (let i = 3; i < px.length; i += 64) { total++; if (px[i] === 0) clear++; }
        if (clear / total > 0.45) reveal();
      };
    });
    return h("div", { class: "game" }, holder, skip);
  }

  function swapGame(box, media) {
    const n = 3;
    const order = [...Array(n * n).keys()];
    do { order.sort(() => Math.random() - 0.5); } while (order.every((v, i) => v === i));
    const grid = h("div", { class: "swap", style: `aspect-ratio:${box.image.w}/${box.image.h};grid-template-columns:repeat(${n},1fr)` });
    const wrap = h("div", { class: "game" });
    let first = null;
    const z = { cols: n, rows: n };
    const done = () => wrap.replaceChildren(h("img", { src: media.image, alt: "" }), h("p", { class: "words" }, box.text || "拼好了！💞"));
    const draw = () => grid.replaceChildren(...order.map((v, i) => {
      const tile = pieceEl(z, v, media.image, "tile" + (first === i ? " held" : ""), "button");
      tile.onclick = () => {
        if (first === null) first = i;
        else { [order[first], order[i]] = [order[i], order[first]]; first = null; }
        draw();
        if (order.every((val, k) => val === k)) setTimeout(done, 500);
      };
      return tile;
    }));
    draw();
    wrap.append(h("p", { class: "muted" }, "點兩塊交換位置，把照片拼回來"), grid,
      h("button", { class: "link", onclick: done }, "跳過，直接看"));
    return wrap;
  }

  // 共用：選擇題。猜錯的選項會變灰，猜對才結束
  function guessOptions(box, onWrong, onRight) {
    const msg = h("p", { class: "muted" });
    const list = h("div", {}, box.options.map((label, i) => h("button", {
      class: "choice", onclick: (e) => {
        const btn = e.currentTarget;
        btn.disabled = true;
        if (i !== box.answer) { btn.classList.add("wrong"); msg.textContent = "不是喔，再猜一次"; onWrong(); return; }
        btn.classList.add("right");
        list.querySelectorAll("button").forEach((b) => { b.disabled = true; });
        onRight();
      },
    }, label)));
    return [list, msg];
  }
  const resultNodes = (box, win) => [h("p", { class: "words" }, win), box.text ? h("p", { class: "words" }, box.text) : ""];

  function zoomGame(box, media) {
    const levels = [4, 2, 1];
    let level = 0;
    const img = h("img", { src: media.image, alt: "", style: `transform:scale(${levels[0]})` });
    const frame = h("div", { class: "zoom" }, img);
    const wrap = h("div", { class: "game" });
    const finish = (win) => { img.style.transform = "scale(1)"; wrap.replaceChildren(frame, ...resultNodes(box, win)); };
    wrap.append(h("p", { class: "words" }, box.question || "猜猜這是哪裡？"), frame,
      ...guessOptions(box,
        () => { level = Math.min(level + 1, levels.length - 1); img.style.transform = `scale(${levels[level]})`; },
        () => finish("答對了！💞")),
      h("button", { class: "link", onclick: () => finish(`答案是「${box.options[box.answer]}」`) }, "跳過，直接看"));
    return wrap;
  }

  function soundGame(box, media, audio) {
    const wrap = h("div", { class: "game" });
    const voice = media.audio ? voiceButton(media, audio) : "";
    const finish = (win) => wrap.replaceChildren(h("div", { class: "big-emoji" }, "🎧"), voice, ...resultNodes(box, win));
    wrap.append(h("p", { class: "words" }, box.question || "聽聽看，猜猜這是什麼？"), voice,
      ...guessOptions(box, () => {}, () => finish("答對了！💞")),
      h("button", { class: "link", onclick: () => finish(`答案是「${box.options[box.answer]}」`) }, "跳過，直接看"));
    return wrap;
  }

  // 兩真一假：選一句 → 確認鎖定。答案不放在網頁裡，見面再一起看
  function truthGame(box) {
    const wrap = h("div", { class: "game" });
    const draw = (picked) => {
      const locked = box.id in state.locks;
      const chosen = locked ? state.locks[box.id] : picked;
      const buttons = box.options.map((label, i) => h("button", {
        class: "choice" + (chosen === i ? " picked" : ""), disabled: locked, onclick: () => draw(i),
      }, (locked && chosen === i ? "🔒 " : "") + label));
      let below = h("p", { class: "muted" }, "點一句妳覺得是假的");
      if (locked) {
        below = h("div", {}, h("p", { class: "words" }, "鎖定了！"), h("p", { class: "words" }, box.text || "答案見面公布。"));
      } else if (picked !== undefined) {
        below = h("div", {}, h("p", { class: "words" }, "要鎖定這個答案嗎？鎖了就不能改"),
          h("button", { class: "btn", onclick: () => { state.locks[box.id] = picked; save(); draw(); } }, "鎖定 🔒"),
          h("button", { class: "btn ghost", onclick: () => draw() }, "再想想"));
      }
      wrap.replaceChildren(h("p", { class: "words" }, box.question || "哪一句是假的？"), ...buttons, below);
    };
    draw();
    return wrap;
  }

  // 一筆畫：固定的愛心圖，每條線只能走一次
  function heartGame(box) {
    const P = { T: [50, 28], a: [28, 12], b: [8, 31], L: [22, 58], B: [50, 90], R: [78, 58], c: [92, 31], d: [72, 12], C: [50, 58] };
    const E = ["T-a", "a-b", "b-L", "L-B", "B-R", "R-c", "c-d", "d-T", "T-L", "T-R", "T-C", "C-B", "L-C", "C-R"].map((s) => s.split("-"));
    const el = (tag, attrs) => {
      const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
      for (const k in attrs) node.setAttribute(k, attrs[k]);
      return node;
    };
    const svg = el("svg", { viewBox: "0 0 100 102", class: "heart" });
    const fill = el("path", { class: "heart-fill", d: "M" + ["T", "a", "b", "L", "B", "R", "c", "d"].map((n) => P[n].join(" ")).join("L") + "Z" });
    const lines = E.map(([u, v]) => el("line", { x1: P[u][0], y1: P[u][1], x2: P[v][0], y2: P[v][1] }));
    const dots = {};
    svg.append(fill, ...lines);
    for (const n in P) { dots[n] = el("circle", { cx: P[n][0], cy: P[n][1], r: 3.6, "data-n": n }); svg.append(dots[n]); }
    const msg = h("p", { class: "muted" }, "從一個點開始，沿著線一筆畫完，每條線只能走一次");
    const used = new Set();
    let at = null, down = false;
    const edge = (u, v) => E.findIndex(([x, y], k) => !used.has(k) && ((x === u && y === v) || (y === u && x === v)));
    const stuck = (u) => !E.some(([x, y], k) => !used.has(k) && (x === u || y === u));
    const paint = () => {
      lines.forEach((l, i) => l.classList.toggle("on", used.has(i)));
      for (const n in dots) dots[n].classList.toggle("at", n === at);
    };
    const wrap = h("div", { class: "game" });
    const finish = (win) => {
      E.forEach((_, i) => used.add(i)); at = null; paint(); svg.classList.add("done");
      wrap.replaceChildren(svg, ...resultNodes(box, win));
    };
    const reset = () => {
      used.clear(); at = null; msg.textContent = "再試一次";
      for (const k in dots) dots[k].classList.remove("hint");
      paint();
    };
    const visit = (n) => {
      if (svg.classList.contains("done")) return;
      if (at !== null) {
        const i = n === at ? -1 : edge(at, n);
        if (i < 0) return;
        used.add(i);
      }
      at = n;
      for (const k in dots) dots[k].classList.remove("hint");
      paint();
      if (used.size === E.length) return finish("畫好了！💗");
      msg.textContent = stuck(at) ? "走到死路了，按「重來」" : `還剩 ${E.length - used.size} 條線`;
    };
    const near = (e) => {
      const r = svg.getBoundingClientRect();
      const x = ((e.clientX - r.left) / r.width) * 100, y = ((e.clientY - r.top) / r.height) * 102;
      const n = Object.keys(P).find((k) => Math.hypot(P[k][0] - x, P[k][1] - y) < 8);
      if (n) visit(n);
    };
    svg.addEventListener("pointerdown", (e) => { down = true; try { svg.setPointerCapture(e.pointerId); } catch (_) { /* 沒關係 */ } near(e); });
    svg.addEventListener("pointermove", (e) => { if (down) near(e); });
    ["pointerup", "pointercancel"].forEach((t) => svg.addEventListener(t, () => { down = false; }));
    // 提示文字放在圖下面：字數變化時圖才不會跳動
    wrap.append(svg, msg, h("div", { class: "game-actions" },
      h("button", { class: "link", onclick: reset }, "重來"),
      h("button", { class: "link", onclick: () => { reset(); dots.T.classList.add("hint"); dots.B.classList.add("hint"); msg.textContent = "從閃爍的點開始"; } }, "提示"),
      h("button", { class: "link", onclick: () => finish("送妳一顆愛心 💗") }, "跳過，直接看")));
    return wrap;
  }

  // ---------- 問妳、放假一起做 ----------
  const filled = (box) => (state.answers[box.id] || []).map((text, i) => ({ text: text.trim(), i, box })).filter((x) => x.text);
  const shareText = (box) => `${boxMessage(box)}${filled(box).map((x, n) => `${n + 1}. ${x.text}`).join("\n")}`;

  function questionCard(box) {
    const share = h("div", {});
    const refresh = () => share.replaceChildren(
      (filled(box).length ? lineLink(shareText(box), "用 LINE 傳給他") : replyButton(box)) || "");
    const inputs = [0, 1, 2].map((i) => {
      const input = h("input", { type: "text", placeholder: `第 ${i + 1} 個`, maxlength: "40" });
      input.value = (state.answers[box.id] || [])[i] || "";
      input.addEventListener("input", () => {
        const list = state.answers[box.id] || ["", "", ""];
        list[i] = input.value;
        state.answers[box.id] = list;
        delete state.done[`${box.id}-${i}`];
        save(); refresh();
      });
      return input;
    });
    refresh();
    return h("div", { class: "game ask" }, h("div", { class: "big-emoji" }, "💭"), h("p", { class: "words" }, box.question), inputs,
      h("p", { class: "muted" }, "會自動存起來，放假一起轉轉盤。現在不想填也沒關係。"), share);
  }

  function wishTab() {
    const asked = data.boxes.filter((b) => b.type === "提問" && b.id in state.opened);
    const page = h("div", { class: "page" }, h("header", {}, h("h1", {}, "放假一起做")));
    if (!asked.length) {
      page.append(h("div", { class: "empty" }, h("p", {}, "有些盒子會問妳問題"), h("p", { class: "muted" }, "妳的答案會收在這裡，放假一起轉轉盤")));
      return page;
    }
    for (const category of [...new Set(asked.map((b) => b.category))]) {
      const mine = asked.filter((b) => b.category === category);
      const items = mine.flatMap(filled);
      const todo = items.filter((x) => !state.done[`${x.box.id}-${x.i}`]);
      const section = h("section", {}, h("h2", {}, category));
      items.forEach((x) => {
        const id = `${x.box.id}-${x.i}`;
        const check = h("input", { type: "checkbox" });
        check.checked = Boolean(state.done[id]);
        check.onchange = () => {
          if (check.checked) state.done[id] = now().getTime(); else delete state.done[id];
          save(); const y = window.scrollY; render(); window.scrollTo(0, y);
        };
        section.append(h("label", { class: "wish" + (check.checked ? " done" : "") }, check, h("span", {}, x.text)));
      });
      if (items.length) {
        section.append(h("button", {
          class: "btn", disabled: todo.length < 2, onclick: () => wheelScreen(category, todo.map((x) => x.text)),
        }, todo.length < 2 ? "要有兩個沒做過的才能轉" : "🎡 轉轉看"));
      }
      mine.forEach((b) => section.append(h("button", {
        class: "row", onclick: () => contentScreen(b, {}, null, false),
      }, h("span", { class: "ico" }, "✏️"), h("span", { class: "grow" }, h("strong", {}, b.question),
        h("small", {}, filled(b).length ? "改答案" : "還沒填")))));
      page.append(section);
    }
    return page;
  }

  function wheelScreen(category, items) {
    const colors = ["#f4768c", "#ffd966", "#8bbf8a", "#82b6e8", "#b79be8", "#f6a46b"];
    const n = items.length, slice = 360 / n;
    // 最後一格不要和第一格同色
    const color = (i) => colors[i === n - 1 && n % colors.length === 1 ? 3 : i % colors.length];
    const wheel = h("div", { class: "wheel", style: `background:conic-gradient(${items.map((_, i) => `${color(i)} ${i * slice}deg ${(i + 1) * slice}deg`).join(",")})` },
      items.map((_, i) => h("b", { style: `transform:rotate(${(i + 0.5) * slice}deg)` }, h("span", {}, String(i + 1)))));
    const result = h("p", { class: "words" });
    const tell = h("div", {});
    let turns = 0;
    const spin = h("button", { class: "btn" }, "轉！");
    spin.onclick = () => {
      const k = Math.floor(Math.random() * n);
      turns += 5;
      spin.disabled = true; result.textContent = "…"; tell.replaceChildren();
      wheel.style.transform = `rotate(${turns * 360 - (k + 0.5) * slice}deg)`;
      setTimeout(() => {
        result.textContent = `就決定是：${items[k]} 🎉`; spin.disabled = false; spin.textContent = "再轉一次";
        tell.replaceChildren(lineLink(`🎡 轉盤（${category}）轉到：${items[k]}\n`, "用 LINE 告訴他") || "");
      }, FX.reduced() ? 300 : 3200);
    };
    show(h("div", { class: "page center" }, h("h2", {}, category),
      h("div", { class: "wheel-wrap" }, h("i", {}), wheel), result, spin, tell,
      h("ol", { class: "wheel-list" }, items.map((t, i) => h("li", { style: `border-color:${color(i)}` }, t))),
      h("button", { class: "btn ghost", onclick: goBack }, "回去")));
    window.scrollTo(0, 0);
  }

  // ---------- 拼圖冊 ----------
  const puzzle = (id) => data.puzzles.find((z) => z.id === id);
  const pieceKey = (p, i) => `${p}-${i}`;
  const ownedPieces = () => data.boxes.filter((b) => b.drop && b.id in state.opened).map((b) => b.drop);
  const bagPieces = () => ownedPieces().filter((d) => !state.placed[pieceKey(d.p, d.i)]);

  function pieceEl(z, i, url, cls, tag) {
    const c = i % z.cols, r = Math.floor(i / z.cols);
    const x = z.cols > 1 ? (c / (z.cols - 1)) * 100 : 0;
    const y = z.rows > 1 ? (r / (z.rows - 1)) * 100 : 0;
    const ratio = z.image ? `aspect-ratio:${z.image.w * z.rows}/${z.image.h * z.cols};` : "";
    return h(tag || "div", {
      class: cls,
      style: `${ratio}background-image:url("${url}");background-size:${z.cols * 100}% ${z.rows * 100}%;background-position:${x}% ${y}%`,
    });
  }

  function puzzleTab() {
    const bagScroll = root.querySelector(".bag")?.scrollLeft || 0; // 重畫前先記住碎片袋捲到哪
    const owned = ownedPieces();
    const page = h("div", { class: "page puzzles" }, h("header", {}, h("h1", {}, "拼圖冊")));
    if (!owned.length) {
      page.append(h("div", { class: "empty" }, h("p", {}, "開盒子就會掉碎片"), h("p", { class: "muted" }, "湊滿一整張，可以跟他兌換一個承諾")));
      return page;
    }
    const bag = bagPieces();
    const hint = h("p", { class: "muted center" },
      bag.length ? (selected ? "再點照片上的位置放進去" : "先點下面的一片碎片") : "碎片都放好了");
    page.append(hint);
    const ids = [...new Set(owned.map((d) => d.p))].sort((a, b) => a - b);
    ids.forEach((id) => {
      const z = puzzle(id);
      const total = z.cols * z.rows;
      const placed = [...Array(total).keys()].filter((i) => state.placed[pieceKey(id, i)]).length;
      const board = h("div", { class: "board", style: `aspect-ratio:${z.image.w}/${z.image.h};grid-template-columns:repeat(${z.cols},1fr)` });
      const section = h("section", {}, h("h2", {}, `第 ${id} 張`), board);
      const party = celebrate === id;
      page.append(section);
      mediaUrl(z.image).then((url) => {
        for (let i = 0; i < total; i++) {
          if (state.placed[pieceKey(id, i)]) {
            const fresh = justPlaced === pieceKey(id, i);
            const el = pieceEl(z, i, url, "slot filled" + (fresh ? " just" : ""));
            board.append(el);
            if (fresh) {
              justPlaced = null;
              if (!party) requestAnimationFrame(() => FX.burst(...FX.centerOf(el), { count: 12, spread: 60 }));
            }
            continue;
          }
          const slot = pieceEl(z, i, url, "slot ghost", "button");
          slot.setAttribute("aria-label", "空格");
          slot.onclick = () => place(id, i, slot);
          board.append(slot);
        }
        if (party && celebrate === id) {
          celebrate = null; // 只慶祝一次
          board.classList.add("complete");
          setTimeout(() => {
            if (!board.isConnected) return;
            FX.rain();
            FX.burst(...FX.centerOf(board), { count: 36, spread: 180 });
          }, 350);
        }
      }).catch(() => board.append(h("p", {}, "照片讀不到，等一下再試")));
      if (placed === total) {
        const used = state.redeemed[id];
        section.append(h("div", { class: "promise" + (party ? " flip" : "") }, h("small", {}, "🎟️ 兌換券"), h("p", { class: "words" }, z.promise),
          used ? h("p", { class: "muted" }, "已經兌換過了") : h("button", {
            class: "btn", onclick: () => {
              if (!confirm("確定他已經兌現了嗎？")) return;
              state.redeemed[id] = now().getTime(); save(); render();
            },
          }, "他兌現了"),
          lineLink(`🎟️ 我湊滿第 ${id} 張拼圖了！\n兌換券：${z.promise}\n`, used ? "用 LINE 傳給他" : "用 LINE 跟他兌換")));
      }
    });
    if (bag.length) {
      const tray = h("div", { class: "bag" });
      const ready = bag.map((d) => {
        const z = puzzle(d.p);
        const on = selected && selected.p === d.p && selected.i === d.i;
        return mediaUrl(z.image).then((url) => {
          const el = pieceEl(z, d.i, url, "piece" + (on ? " held" : ""), "button");
          el.setAttribute("aria-label", "碎片");
          el.style.order = String(((d.p * 31 + d.i * 17) % 97));
          el.onclick = () => {
            selected = on ? null : d;
            const y = window.scrollY;
            render();
            window.scrollTo(0, y);
          };
          tray.append(el);
        }).catch(() => {});
      });
      Promise.all(ready).then(() => { tray.scrollLeft = bagScroll; });
      return [page, tray];
    }
    return page;
  }

  function place(p, i, slot) {
    if (!selected) return;
    if (selected.p !== p || selected.i !== i) {
      slot.classList.remove("shake"); void slot.offsetWidth; slot.classList.add("shake");
      return;
    }
    state.placed[pieceKey(p, i)] = now().getTime();
    save();
    selected = null;
    justPlaced = pieceKey(p, i);
    const z = puzzle(p);
    const done = [...Array(z.cols * z.rows).keys()].every((k) => state.placed[pieceKey(p, k)]);
    if (done) celebrate = p;
    const y = window.scrollY;
    render();
    window.scrollTo(0, y);
    if (done) {
      setTimeout(() => {
        const coupon = root.querySelector(".promise.flip");
        if (coupon) coupon.scrollIntoView({ block: "center", behavior: FX.reduced() ? "auto" : "smooth" });
      }, 900);
    }
  }

  // ---------- 回憶、設定 ----------
  function memoryTab() {
    const opened = data.boxes.filter((b) => b.id in state.opened).sort((a, b) => state.opened[b.id] - state.opened[a.id]);
    const page = h("div", { class: "page" }, h("header", {}, h("h1", {}, "回憶")));
    if (!opened.length) page.append(h("div", { class: "empty" }, h("p", {}, "開過的盒子會收在這裡")));
    opened.forEach((b) => page.append(openedRow(b)));
    return page;
  }

  // 開過的一盒：用第幾盒和開頭幾個字分辨
  function openedRow(b) {
    const t = new Date(state.opened[b.id]);
    const title = b.type === "長信" ? (b.kind === "special" ? `${b.name}的信` : "一封信") : b.tag;
    return h("button", {
      class: "row", onclick: async () => {
        show(h("p", { class: "center muted" }, "打開中…"));
        try { contentScreen(b, await loadMedia(b), null, false); } catch (_) { render(); }
      },
    }, h("span", { class: "ico" }, typeIcon(b)), h("span", { class: "grow" },
      h("strong", {}, `${b.hidden ? "✨ " : ""}${title}`),
      h("small", {}, `第 ${b.id} 盒・${boxTitle(b)}・${t.getMonth() + 1}/${t.getDate()} 打開`)));
  }

  function replayScreen(list) {
    show(h("div", { class: "page" }, h("header", {}, h("h1", {}, "再聽一次")), list.map(openedRow),
      h("button", { class: "btn ghost", onclick: goBack }, "回去")));
    window.scrollTo(0, 0);
  }

  function settingsTab() {
    return h("div", { class: "page" }, h("header", {}, h("h1", {}, "設定")),
      h("section", {}, h("h2", {}, "這是什麼"),
        h("p", {}, "這裡面的每一樣東西，都是他入伍之前先準備好的。"),
        h("p", {}, "每週三晚上 9:30 多一盒，過節那天也會有。沒開的都會幫妳留著。"),
        h("p", { class: "muted" }, "妳開了什麼，只存在這支手機裡。只有妳自己按 LINE 按鈕才會送出去。主畫面的圖示不要刪，刪掉紀錄會不見。"),
        offlineNote(false)),
      h("button", { class: "btn ghost", onclick: () => { state.paused = true; save(); render(); } }, "先暫停一下"));
  }

  // ---------- 預覽版：跳日期 ----------
  function devBar() {
    const input = h("input", { type: "datetime-local" });
    const t = now();
    input.value = `${S.dayKey(t)}T${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`;
    const go = (value) => {
      devOffset = value ? new Date(value).getTime() - Date.now() : 0;
      try { sessionStorage.setItem("dev-offset", String(devOffset)); } catch (_) { /* 沒關係 */ }
      selected = null; render();
    };
    return h("div", { class: "dev" }, "預覽時間", input,
      h("button", { onclick: () => go(input.value) }, "跳過去"),
      h("button", { onclick: () => go("") }, "現在"),
      h("button", { onclick: () => { localStorage.removeItem(storeKey()); loadState(); selected = null; render(); } }, "清除紀錄"));
  }

  document.addEventListener("visibilitychange", () => {
    // 回到 App 時，如果停在首頁就重新整理一次可開的盒子
    if (!document.hidden && data && document.querySelector("nav") && tab === "boxes") render();
  });
  boot();
})();
