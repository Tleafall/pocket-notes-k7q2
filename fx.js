// 慶祝特效：彩帶、愛心、光圈。全部放在 body 上，換畫面時不會被清掉。
// 只動 transform 和 opacity；iPhone 開了「減少動態效果」就什麼都不放。
(function (root) {
  "use strict";
  const BASE = ["#e85d75", "#ffd966", "#f6a5b8", "#82b6e8", "#8bbf8a"];
  const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const rand = (a, b) => a + Math.random() * (b - a);

  function layer() {
    let el = document.getElementById("fx");
    if (!el) {
      el = document.createElement("div");
      el.id = "fx";
      el.setAttribute("aria-hidden", "true");
      document.body.append(el);
    }
    return el;
  }

  // 放一個元素、播完就移除（分頁在背景時動畫可能不會結束，所以另外設一個保險計時）
  function play(node, frames, options) {
    layer().append(node);
    const anim = node.animate(frames, { fill: "both", ...options });
    const remove = () => {
      node.remove();
      const el = document.getElementById("fx");
      if (el && !el.childElementCount) el.remove();
    };
    anim.onfinish = remove;
    setTimeout(remove, (options.duration || 0) + (options.delay || 0) + 400);
  }

  function particle(colors) {
    const node = document.createElement("i");
    const color = colors[Math.floor(Math.random() * colors.length)];
    const shape = Math.random();
    if (shape < 0.35) {
      node.className = "p-heart";
      node.textContent = "♥";
      node.style.cssText = `color:${color};font-size:${rand(14, 28)}px`;
    } else if (shape < 0.55) {
      node.className = "p-dot";
      node.style.cssText = `background:${color};width:${rand(6, 11)}px;height:${rand(6, 11)}px`;
      node.style.height = node.style.width;
    } else {
      node.className = "p-paper";
      node.style.cssText = `background:${color};width:${rand(6, 9)}px;height:${rand(11, 17)}px`;
    }
    return node;
  }

  // 從一個點往四周噴開，再落下
  function burst(x, y, { colors = BASE, count = 26, spread = 150 } = {}) {
    if (reduced()) return;
    for (let i = 0; i < count; i++) {
      const node = particle(colors);
      node.style.left = `${x}px`;
      node.style.top = `${y}px`;
      const angle = rand(0, Math.PI * 2), far = rand(spread * 0.35, spread);
      const dx = Math.cos(angle) * far, dy = Math.sin(angle) * far - spread * 0.35;
      const turn = rand(-360, 360);
      play(node, [
        { transform: "translate(-50%,-50%) scale(.2) rotate(0deg)", opacity: 1 },
        { transform: `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px)) scale(1) rotate(${turn / 2}deg)`, opacity: 1, offset: 0.55 },
        { transform: `translate(calc(-50% + ${dx * 1.15}px), calc(-50% + ${dy + spread * 0.8}px)) scale(.8) rotate(${turn}deg)`, opacity: 0 },
      ], { duration: rand(800, 1300), easing: "cubic-bezier(.2,.6,.4,1)" });
    }
  }

  // 從畫面上方飄下來
  function rain({ colors = BASE, count = 44 } = {}) {
    if (reduced()) return;
    for (let i = 0; i < count; i++) {
      const node = particle(colors);
      node.style.left = `${rand(0, window.innerWidth)}px`;
      node.style.top = "-24px";
      const sway = rand(-70, 70), turn = rand(-540, 540);
      play(node, [
        { transform: "translate(0,0) rotate(0deg)", opacity: 1 },
        { transform: `translate(${sway}px, ${window.innerHeight * 0.55}px) rotate(${turn / 2}deg)`, opacity: 1, offset: 0.6 },
        { transform: `translate(${-sway / 2}px, ${window.innerHeight + 40}px) rotate(${turn}deg)`, opacity: 0.2 },
      ], { duration: rand(1700, 2600), delay: rand(0, 500), easing: "linear" });
    }
  }

  // 一圈往外擴散的光
  function ring(x, y, color = "#ffe9a8") {
    if (reduced()) return;
    const node = document.createElement("i");
    node.className = "p-ring";
    node.style.cssText = `left:${x}px;top:${y}px;background:radial-gradient(circle, #fff 0%, ${color} 35%, transparent 70%)`;
    play(node, [
      { transform: "translate(-50%,-50%) scale(.1)", opacity: 0.95 },
      { transform: "translate(-50%,-50%) scale(1.6)", opacity: 0 },
    ], { duration: 700, easing: "ease-out" });
  }

  const centerOf = (el) => {
    const r = el.getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  };

  root.FX = { burst, rain, ring, reduced, centerOf, colors: BASE };
})(this);
