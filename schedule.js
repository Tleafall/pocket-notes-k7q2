// 充能與開啟規則。純函式：不碰畫面、不碰儲存，方便用 node 測試。
// opened 的格式：{ 盒子編號: 開啟時間(毫秒) }
(function (root) {
  "use strict";

  function parseDay(s) {
    const [y, m, d] = s.split("-").map(Number);
    return new Date(y, m - 1, d);
  }
  function addDays(date, n) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate() + n);
  }
  function dayKey(date) {
    const p = (n) => String(n).padStart(2, "0");
    return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
  }
  // time 沒給就用 unlockTime（節日盒、入伍夜）；每週的盒子用 weeklyTime
  function atUnlock(cfg, day, time) {
    const [h, m] = (time || cfg.unlockTime).split(":").map(Number);
    return new Date(day.getFullYear(), day.getMonth(), day.getDate(), h, m);
  }
  // "enlist+99"、"discharge+0"、"2027-02-05" 都可以
  function resolveDay(cfg, rule) {
    const rel = /^(enlist|bootEnd|discharge)([+-]\d+)$/.exec(rule);
    return rel ? addDays(parseDay(cfg[rel[1]]), Number(rel[2])) : parseDay(rule);
  }
  const startTime = (cfg) => atUnlock(cfg, parseDay(cfg.enlist));
  const endTime = (cfg) => atUnlock(cfg, parseDay(cfg.discharge));
  const isStarted = (cfg, now) => now >= startTime(cfg);
  const isDischarged = (cfg, now) => now >= endTime(cfg);

  // 每日盒的充能時間點
  function chargeSlots(cfg) {
    const slots = [];
    const bootEnd = parseDay(cfg.bootEnd);
    const discharge = parseDay(cfg.discharge);
    for (let d = addDays(parseDay(cfg.enlist), 1); d < discharge; d = addDays(d, 1)) {
      const days = d <= bootEnd ? cfg.bootWeekdays : cfg.laterWeekdays;
      if (days.includes(d.getDay())) slots.push(atUnlock(cfg, d, cfg.weeklyTime));
    }
    return slots;
  }

  const byId = (a, b) => a.id - b.id;
  const unopened = (boxes, opened) => boxes.filter((b) => !(b.id in opened)).sort(byId);

  // 每日盒：最多累積 cap 個；退伍後剩下的全部開放
  function daily(cfg, boxes, opened, now) {
    const all = boxes.filter((b) => b.kind === "daily");
    const left = unopened(all, opened);
    const next = chargeSlots(cfg).find((t) => t > now) || null;
    if (isDischarged(cfg, now)) return { count: left.length, queue: left, next: null, free: true };
    const events = chargeSlots(cfg).filter((t) => t <= now).map((t) => [t.getTime(), 1]);
    all.forEach((b) => { if (b.id in opened) events.push([opened[b.id], -1]); });
    events.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
    let bank = 0;
    for (const [, delta] of events) bank = Math.max(0, Math.min(cfg.cap, bank + delta));
    const count = Math.min(bank, left.length);
    return { count, queue: left.slice(0, count), next, free: false };
  }

  // 特別盒：到那天的開放時間就能開，之後一直留著
  function specials(cfg, boxes, opened, now) {
    return unopened(boxes.filter((b) => b.kind === "special"), opened)
      .filter((b) => {
        const [rule, time] = cfg.specials[b.name].split("@"); // 例："enlist+0@21:30"
        return now >= atUnlock(cfg, resolveDay(cfg, rule), time);
      });
  }

  // 心情系列：每個系列每天限 1 盒，抽哪一盒由「日期＋系列名」決定：
  // 同一天重開畫面抽到同一盒，隔天換一盒
  function pick(seed, n) {
    let h = 2166136261;
    for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
    return h % n;
  }
  // 心情系列
  function mood(cfg, boxes, opened, now) {
    const names = [];
    const all = boxes.filter((b) => b.kind === "mood").sort(byId);
    all.forEach((b) => { if (!names.includes(b.series)) names.push(b.series); });
    return names.map((series) => {
      const mine = all.filter((b) => b.series === series);
      const left = unopened(mine, opened);
      const usedToday = mine.some((b) => b.id in opened && dayKey(new Date(opened[b.id])) === dayKey(now));
      const allowed = isStarted(cfg, now) && left.length > 0 && (isDischarged(cfg, now) || !usedToday);
      return { series, left: left.length, usedToday, next: allowed ? left[pick(dayKey(now) + series, left.length)] : null };
    });
  }

  // 這一天屬於哪個週末（回傳那個週五的日期）；平日回傳 null
  function weekendKey(date) {
    const back = { 5: 0, 6: 1, 0: 2 }[date.getDay()];
    return back === undefined ? null : dayKey(addDays(date, -back));
  }

  // 週末盒：週五到週日，每個週末限 1 盒；入伍當天不算
  function weekend(cfg, boxes, opened, now) {
    const all = boxes.filter((b) => b.kind === "weekend");
    const left = unopened(all, opened);
    const key = weekendKey(now);
    const used = key !== null && all.some((b) => b.id in opened && weekendKey(new Date(opened[b.id])) === key);
    const free = isDischarged(cfg, now);
    const begun = now >= addDays(parseDay(cfg.enlist), 1);
    const allowed = begun && left.length > 0 && (free || (key !== null && !used));
    return { left: left.length, begun, isWeekend: key !== null, used, free, next: allowed ? left[0] : null };
  }

  // 目前能開的所有盒子編號（開盒前再檢查一次用）
  function openable(cfg, boxes, opened, now) {
    if (!isStarted(cfg, now)) return new Set();
    const ids = new Set();
    const d = daily(cfg, boxes, opened, now);
    d.queue.forEach((b) => ids.add(b.id)); // 累積的盒子可以挑想開的先開
    specials(cfg, boxes, opened, now).forEach((b) => ids.add(b.id));
    mood(cfg, boxes, opened, now).forEach((m) => m.next && ids.add(m.next.id));
    const w = weekend(cfg, boxes, opened, now);
    if (w.next) ids.add(w.next.id);
    return ids;
  }

  const api = { parseDay, addDays, dayKey, resolveDay, startTime, endTime, isStarted, isDischarged,
    chargeSlots, daily, specials, mood, weekend, weekendKey, openable };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Schedule = api;
})(this);
