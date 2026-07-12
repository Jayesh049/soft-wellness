// Fixed full-screen starry night behind everything: twinkling stars, a glowing
// moon, drifting hearts and the occasional shooting star.
interface Star { x: number; y: number; r: number; a: number; p: number; }
interface Floater { x: number; y: number; s: number; sp: number; o: number; }
interface Shooter { x: number; y: number; vx: number; vy: number; life: number; }

export function mountStarfield() {
  const cv = document.createElement("canvas");
  cv.id = "starfield";
  document.body.prepend(cv);
  const ctx = cv.getContext("2d")!;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);

  let W = 0, H = 0;
  let stars: Star[] = [];
  let floaters: Floater[] = [];
  let shooters: Shooter[] = [];
  const t0 = performance.now();
  let last = t0;

  function resize() {
    W = window.innerWidth;
    H = window.innerHeight;
    cv.width = Math.round(W * dpr);
    cv.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const n = Math.round((W * H) / 4500);
    stars = Array.from({ length: n }, () => ({
      x: Math.random() * W,
      y: Math.random() * H,
      r: Math.random() * 1.4 + 0.3,
      a: Math.random() * 0.6 + 0.25,
      p: Math.random() * 6.28,
    }));
    floaters = Array.from({ length: 9 }, () => ({
      x: Math.random() * W,
      y: Math.random() * H,
      s: Math.random() * 10 + 7,
      sp: Math.random() * 16 + 8,
      o: Math.random() * 0.3 + 0.12,
    }));
  }

  function moon() {
    const mx = W * 0.82, my = H * 0.16, mr = Math.min(W, H) * 0.05;
    const g = ctx.createRadialGradient(mx, my, mr * 0.4, mx, my, mr * 4.5);
    g.addColorStop(0, "rgba(255,245,225,0.35)");
    g.addColorStop(1, "rgba(255,245,225,0)");
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(mx, my, mr * 4.5, 0, 6.29); ctx.fill();
    ctx.fillStyle = "#fdf3df";
    ctx.beginPath(); ctx.arc(mx, my, mr, 0, 6.29); ctx.fill();
    ctx.fillStyle = "rgba(216,206,180,0.45)";
    [[0.32, -0.2, 0.26], [-0.26, 0.24, 0.2], [0.08, 0.36, 0.15]].forEach((c) => {
      ctx.beginPath(); ctx.arc(mx + c[0] * mr, my + c[1] * mr, c[2] * mr, 0, 6.29); ctx.fill();
    });
  }

  function heartPath(x: number, y: number, s: number) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(s / 16, s / 16);
    ctx.beginPath();
    ctx.moveTo(0, 4);
    ctx.bezierCurveTo(0, 2, -2, -3, -6, -3);
    ctx.bezierCurveTo(-12, -3, -12, 5, -12, 5);
    ctx.bezierCurveTo(-12, 9, -6, 13, 0, 16);
    ctx.bezierCurveTo(6, 13, 12, 9, 12, 5);
    ctx.bezierCurveTo(12, 5, 12, -3, 6, -3);
    ctx.bezierCurveTo(2, -3, 0, 2, 0, 4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function frame(now: number) {
    const t = now - t0;
    const dt = Math.min(now - last, 50);
    last = now;
    ctx.clearRect(0, 0, W, H);

    moon();

    for (const s of stars) {
      const a = s.a * (0.45 + 0.55 * Math.sin(t * 0.002 + s.p));
      ctx.fillStyle = `rgba(255,255,255,${a.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, 6.29);
      ctx.fill();
    }

    for (const f of floaters) {
      f.y -= (f.sp * dt) / 1000;
      if (f.y < -20) { f.y = H + 20; f.x = Math.random() * W; }
      ctx.fillStyle = `rgba(255,150,185,${f.o.toFixed(2)})`;
      heartPath(f.x, f.y, f.s);
    }

    if (Math.random() < 0.004 && shooters.length < 2) {
      shooters.push({ x: Math.random() * W * 0.6, y: Math.random() * H * 0.4, vx: 6 + Math.random() * 5, vy: 3 + Math.random() * 3, life: 1 });
    }
    shooters = shooters.filter((sh) => sh.life > 0);
    for (const sh of shooters) {
      sh.x += sh.vx; sh.y += sh.vy; sh.life -= 0.012;
      ctx.strokeStyle = `rgba(255,255,255,${sh.life})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(sh.x, sh.y);
      ctx.lineTo(sh.x - sh.vx * 6, sh.y - sh.vy * 6);
      ctx.stroke();
    }

    requestAnimationFrame(frame);
  }

  resize();
  let to: number;
  window.addEventListener("resize", () => {
    clearTimeout(to);
    to = window.setTimeout(resize, 150);
  });
  requestAnimationFrame(frame);
}
