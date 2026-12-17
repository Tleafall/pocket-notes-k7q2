// 禮物盒的畫法（自己畫的 SVG，不用任何圖庫）。
// 結構：div.gift 裡有 .body、.lid、.bow、.spark 四層，各自一張同樣座標的 SVG，開盒時蓋子和蝴蝶結可以單獨飛走。
// 顏色由外層的系列樣式決定（--box、--box2、--ribbon）；漸層只用黑白透明度，所以所有盒子能共用。
(function (root) {
  "use strict";
  const NS = "http://www.w3.org/2000/svg";
  const SKINS = ["default", "boot", "first", "second", "special", "mood", "weekend"];

  const heart = "M0 3.6C-5 .2-5.6-2.4-4.2-4C-2.8-5.4-.9-4.9 0-3.2C.9-4.9 2.8-5.4 4.2-4C5.6-2.4 5 .2 0 3.6Z";
  const star = "M0-5.5L1.5-1.9L5.4-1.6L2.4 1L3.4 4.8L0 2.7L-3.4 4.8L-2.4 1L-5.4-1.6L-1.5-1.9Z";
  const glint = "M0-8C.9-2.6 2.6-.9 8 0C2.6.9.9 2.6 0 8C-.9 2.6-2.6.9-8 0C-2.6-.9-.9-2.6 0-8Z";

  const pattern = (id, size, body, extra = "") =>
    `<pattern id="p-${id}" width="${size}" height="${size}" patternUnits="userSpaceOnUse" ${extra}>${body}</pattern>`;
  const at = (d, x, y, s = 1, o = 0.42) => `<path d="${d}" transform="translate(${x} ${y}) scale(${s})" fill="#fff" opacity="${o}"/>`;
  const PATTERNS = {
    default: pattern("default", 28, at(heart, 7, 8) + at(heart, 21, 22, 0.7, 0.3)),
    boot: pattern("boot", 22, '<circle cx="6" cy="6" r="3.4" fill="#fff" opacity=".38"/><circle cx="17" cy="17" r="2" fill="#fff" opacity=".3"/>'),
    first: pattern("first", 18, '<rect width="7" height="18" fill="#fff" opacity=".26"/><rect x="10" width="2" height="18" fill="#fff" opacity=".2"/>', 'patternTransform="rotate(35)"'),
    second: pattern("second", 30, at(star, 8, 9) + at(star, 23, 23, 0.65, 0.3) + '<circle cx="24" cy="7" r="1.4" fill="#fff" opacity=".5"/>'),
    special: pattern("special", 26, at(glint, 8, 8, 0.75, 0.7) + at(glint, 20, 20, 0.45, 0.55) + '<circle cx="21" cy="6" r="1.2" fill="#fff" opacity=".7"/>'),
    mood: pattern("mood", 24, at(heart, 6, 7, 1.05) + at(heart, 18, 19, 1.05)),
    weekend: pattern("weekend", 24, '<rect width="12" height="24" fill="#fff" opacity=".2"/><rect width="24" height="12" fill="#fff" opacity=".2"/>'),
  };

  const grad = (id, stops, attrs = 'x1="0" y1="0" x2="1" y2="1"', tag = "linearGradient") =>
    `<${tag} id="${id}" ${attrs}>${stops.map(([o, c, a]) => `<stop offset="${o}" stop-color="${c}" stop-opacity="${a}"/>`).join("")}</${tag}>`;
  const DEFS = [
    grad("g-front", [[0, "#fff", 0.34], [0.42, "#fff", 0], [1, "#3a0a20", 0.2]]),
    grad("g-side", [[0, "#3a0a20", 0.16], [1, "#3a0a20", 0.38]], 'x1="0" y1="0" x2="1" y2="0"'),
    grad("g-top", [[0, "#fff", 0.55], [0.6, "#fff", 0.16], [1, "#fff", 0.32]], 'x1="0" y1="1" x2="1" y2="0"'),
    grad("g-satin", [[0, "#3a1500", 0.24], [0.28, "#fff", 0.6], [0.5, "#fff", 0.04], [0.78, "#fff", 0.28], [1, "#3a1500", 0.22]], 'x1="0" y1="0" x2="1" y2="0"'),
    grad("g-loop", [[0, "#fff", 0.65], [0.35, "#fff", 0.05], [0.62, "#3a1500", 0.18], [0.85, "#fff", 0.3], [1, "#3a1500", 0.1]], 'x1="0" y1="0" x2=".7" y2="1"'),
    grad("g-glow", [[0, "#fffdf0", 1], [0.45, "#ffe27a", 0.75], [1, "#ffb52e", 0]], "", "radialGradient"),
    grad("g-shadow", [[0, "#5a1830", 0.3], [0.7, "#5a1830", 0.12], [1, "#5a1830", 0]], "", "radialGradient"),
    ...SKINS.map((k) => PATTERNS[k]),
  ].join("");

  const poly = (points, cls, extra = "") => `<polygon points="${points}" ${cls ? `class="${cls}"` : ""} ${extra}/>`;
  const shade = (points, fill) => poly(points, "", `fill="${fill}"`);
  const both = (points, cls, overlay) => poly(points, cls) + shade(points, overlay);

  function bodyArt(skin) {
    const front = "32,98 142,98 142,178 32,178", side = "142,98 170,82 170,160 142,178";
    return [
      '<ellipse cx="102" cy="178" rx="90" ry="15" fill="url(#g-shadow)"/>',
      // 打開後看得到的盒子內部
      poly("32,98 60,82 170,82 142,98", "c2"), shade("32,98 60,82 170,82 142,98", "#3a0a20a6"),
      '<ellipse cx="101" cy="93" rx="62" ry="12" fill="url(#g-glow)"/>',
      poly(front, "c2"), poly(front, "pat", `fill="url(#p-${skin})"`), shade(front, "url(#g-front)"),
      both(side, "c2", "url(#g-side)"),
      both("76,98 100,98 100,178 76,178", "cr", "url(#g-satin)"),
      both("151,92.9 161,87.1 161,165.1 151,170.9", "cr", "#3a15004d"),
      // 底部金邊
      both("32,170 142,170 142,173.5 32,173.5", "cr", "#ffffff40"),
      both("142,170 170,152 170,155.5 142,173.5", "cr", "#3a150055"),
      '<polygon points="39,102 52,102 39,146" fill="#fff" opacity=".22"/>',
      '<path d="M142 99V177" stroke="#fff" stroke-width="1.4" opacity=".45"/>',
    ].join("");
  }

  function lidArt(skin) {
    const front = "24,82 148,82 148,105 24,105", side = "148,82 180,64 180,87 148,105", top = "24,82 56,64 180,64 148,82";
    return [
      shade("32,105 142,105 142,111 32,111", "#3a0a2038"),
      both(side, "c1", "url(#g-side)"),
      poly(front, "c1"), poly(front, "pat", `fill="url(#p-${skin})"`), shade(front, "url(#g-front)"),
      poly(top, "c1"), poly(top, "pat", `fill="url(#p-${skin})" opacity=".6"`), shade(top, "url(#g-top)"),
      both("75,82 101,82 133,64 107,64", "cr", "url(#g-satin)"),
      both("36.8,74.8 160.8,74.8 168,70.7 44,70.7", "cr", "#ffffff33"),
      both("75,82 101,82 101,105 75,105", "cr", "url(#g-satin)"),
      both("160.8,74.8 168,70.7 168,93.7 160.8,97.8", "cr", "#3a15003d"),
      both("24,101.5 148,101.5 148,105 24,105", "cr", "#ffffff30"),
      '<path d="M24.5 82.4H148L179.5 64.6" fill="none" stroke="#fff" stroke-width="1.6" opacity=".75"/>',
    ].join("");
  }

  function bowArt() {
    const piece = (d, overlay) => `<path d="${d}" class="cr"/><path d="${d}" fill="${overlay}" stroke="#7a3a0022" stroke-width="1"/>`;
    return [
      '<ellipse cx="104" cy="74" rx="34" ry="6" fill="#3a0a20" opacity=".16"/>',
      piece("M98 70C92 82 80 91 63 95L69 85L58 81C76 79 89 73 99 65Z", "url(#g-satin)"),
      piece("M108 70C117 85 132 93 150 91L142 83L152 76C134 77 119 73 108 65Z", "url(#g-satin)"),
      piece("M102 69C88 40 52 24 45 44C39 66 72 80 102 69Z", "url(#g-loop)"),
      piece("M104 69C118 40 154 24 161 44C167 66 134 80 104 69Z", "url(#g-loop)"),
      piece("M97 66C84 50 62 41 57 50C54 61 76 71 97 66Z", "#3a15004a"),
      piece("M109 66C122 50 144 41 149 50C152 61 130 71 109 66Z", "#3a15004a"),
      '<path d="M54 40C60 33 72 34 81 41M152 40C146 33 134 34 125 41" fill="none" stroke="#fff" stroke-width="2.4" stroke-linecap="round" opacity=".7"/>',
      '<rect x="91" y="57" width="24" height="21" rx="9" class="cr"/><rect x="91" y="57" width="24" height="21" rx="9" fill="url(#g-front)"/>',
      '<ellipse cx="99" cy="63" rx="4.6" ry="2.6" fill="#fff" opacity=".8" transform="rotate(-24 99 63)"/>',
    ].join("");
  }

  function sparkArt() {
    return [[26, 52, 1.1], [176, 36, 0.8], [16, 128, 0.7], [188, 116, 1], [62, 24, 0.6], [164, 182, 0.7]]
      .map(([x, y, s], i) => `<g transform="translate(${x} ${y}) scale(${s})"><path class="tw tw${i % 3}" d="${glint}"/></g>`).join("");
  }

  function ensureDefs() {
    if (document.getElementById("gift-defs")) return;
    const holder = document.createElementNS(NS, "svg");
    holder.id = "gift-defs";
    holder.setAttribute("aria-hidden", "true");
    holder.innerHTML = `<defs>${DEFS}</defs>`;
    document.body.append(holder);
  }

  const cache = new Map();
  function layer(name, art) {
    const div = document.createElement("div");
    div.className = name;
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 200 200");
    svg.innerHTML = art;
    div.append(svg);
    return div;
  }

  function make(cls = "gift", skin = "default") {
    if (!SKINS.includes(skin)) skin = "default";
    ensureDefs();
    if (!cache.has(skin)) {
      const el = document.createElement("div");
      el.append(layer("bow", bowArt()), layer("lid", lidArt(skin)), layer("body", bodyArt(skin)), layer("spark", sparkArt()));
      cache.set(skin, el);
    }
    const el = cache.get(skin).cloneNode(true);
    el.className = cls;
    el.setAttribute("aria-hidden", "true");
    return el;
  }

  // 隱藏款揭曉時換成鎏金花紋
  function gild(el) {
    el.classList.add("gilded");
    el.querySelectorAll(".pat").forEach((p) => p.setAttribute("fill", "url(#p-special)"));
  }

  root.Gift = { make, gild, SKINS };
})(this);
