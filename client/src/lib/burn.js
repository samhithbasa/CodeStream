import { calm } from "./scroll";

const POINTS = 90;
const wave = (a) => Math.sin(a * 3 + 1.1) * 0.05 + Math.sin(a * 7 + 4) * 0.035 + Math.sin(a * 13 + 2) * 0.022 + Math.sin(a * 29) * 0.012;

/** The page burns away from the middle and the next one is behind it. `go` changes the page. */
export async function burnTo(go) {
  if (calm || !document.startViewTransition) return go();
  const root = document.documentElement;
  const w = innerWidth, h = innerHeight, far = Math.hypot(w, h) * 0.62;
  const edge = (r) => Array.from({ length: POINTS + 1 }, (_, i) => {
    const a = (i / POINTS) * Math.PI * 2;
    const long = Math.max(0, r * (1 + wave(a)));
    return [w / 2 + Math.cos(a) * long, h / 2 + Math.sin(a) * long];
  });
  const hole = (r) => `polygon(evenodd, 0px 0px, ${w}px 0px, ${w}px ${h}px, 0px ${h}px, 0px 0px, ${edge(r).map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join(", ")}, 0px 0px)`;
  const glow = Object.assign(document.createElement("canvas"), { className: "burn-glow", width: w, height: h });
  root.classList.add("burning");
  document.body.append(glow);
  const move = document.startViewTransition(go);
  try {
    await move.ready;
    const long = 1250;
    const ease = "cubic-bezier(0.5, 0, 0.6, 1)";
    const old = root.animate({ clipPath: [hole(1), hole(far * 1.15)] }, { duration: long, easing: ease, fill: "both", pseudoElement: "::view-transition-old(root)" });
    const ctx = glow.getContext("2d");
    const sparks = Array.from({ length: 70 }, () => ({ a: Math.random() * 6.283, late: Math.random() * 0.8, rise: 30 + Math.random() * 90, size: 1 + Math.random() * 2.4 }));
    (function draw() {
      const p = old.effect.getComputedTiming().progress ?? 1; // the same clock and easing as the hole
      ctx.clearRect(0, 0, w, h);
      if (p >= 1) return;
      const line = edge(1 + (far * 1.15 - 1) * p);
      for (const [width, colour] of [[34, "rgba(201,157,84,.16)"], [15, "rgba(212,169,90,.42)"], [4, "#f6dda6"]]) {
        ctx.beginPath();
        line.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
        ctx.lineWidth = width;
        ctx.lineJoin = "round";
        ctx.strokeStyle = colour;
        ctx.stroke();
      }
      for (const s of sparks) {
        const age = (p - s.late) / 0.2;
        if (age < 0 || age > 1) continue;
        const r = far * 1.15 * s.late;
        ctx.globalAlpha = 1 - age;
        ctx.fillStyle = "#e4bd70";
        ctx.fillRect(w / 2 + Math.cos(s.a) * r + Math.sin(age * 5 + s.a) * 8, h / 2 + Math.sin(s.a) * r - age * s.rise, s.size, s.size);
      }
      ctx.globalAlpha = 1;
      requestAnimationFrame(draw);
    })();
    await move.finished;
  } finally {
    root.classList.remove("burning");
    glow.remove();
  }
}
