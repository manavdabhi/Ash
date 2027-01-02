// Draws Ash's eyes on a canvas from a set of numeric parameters.
// Every expression is a blend of parameters, so any face can morph into any
// other: round → flat lid → ^ ^, and the special faces (spirals for dizzy,
// >_< for a squeeze, hearts, blush, sparkles) cross-fade in and out.

import type { EyePreset } from "@/bindings/EyePreset";

export interface EyeFrame {
  preset: EyePreset;
  open: number;
  top: number;
  bottom: number;
  width: number;
  tilt: number;
  lookX: number;
  lookY: number;
  glow: number;
  scale: number;
  blink: number;
  r: number;
  g: number;
  b: number;
  /** 0–1: dizzy spirals. */
  spiral: number;
  /** Spiral rotation (radians). */
  spiralAngle: number;
  /** 0–1: squeezed >_< eyes. */
  chevron: number;
  /** 0–1: heart eyes. */
  heart: number;
  /** 0–1: soft blush under the eyes. */
  blush: number;
  /** 0–1: little sparkles around the eyes. */
  sparkle: number;
  /** Multiplies glow (appearance setting × time of day). */
  glowIntensity: number;
  /** Glow colour (purple, tinted by time of day and album art). */
  glowColor: [number, number, number];
}

/** Canvas size in CSS px (room around the eyes for blush and sparkles). */
export const CANVAS_W = 72;
export const CANVAS_H = 34;

// Eye geometry in CSS px.
const EYE_W = 6.6;
const EYE_H = 13;
const SPACING = 17;
const MAX_SHIFT_X = 4.5;
const MAX_SHIFT_Y = 3;
const K = 0.74; // curve "squareness": 0.55 = ellipse, ~0.9 = rounded rectangle

function eyePath(ctx: CanvasRenderingContext2D, f: EyeFrame, side: -1 | 1) {
  const hw = (EYE_W * f.width) / 2;
  const hh = (EYE_H * Math.max(0.04, f.open * f.blink)) / 2;
  const topH = hh * Math.max(0.05, f.top);
  const botH = hh * f.bottom;
  ctx.save();
  // Positive tilt lowers the inner corners (left eye clockwise, right eye anticlockwise).
  ctx.rotate(-f.tilt * side);
  // Nudge lopsided shapes (flat lids, ^ ^) back towards the centre line.
  ctx.translate(0, -((topH - botH) / 2) * 0.15);
  ctx.beginPath();
  if (f.preset !== "classic") {
    const h = Math.max(0.5, (topH + Math.abs(botH)) / 2);
    const w = hw * 1.45;
    switch (f.preset) {
      case "round": ctx.ellipse(0, 0, w, h * 0.72, 0, 0, 2 * Math.PI); break;
      case "pixel": ctx.rect(-hw, -h * .72, hw * 2, h * 1.44); break;
      case "diamond":
        ctx.moveTo(0, -h); ctx.lineTo(w, 0); ctx.lineTo(0, h); ctx.lineTo(-w, 0); break;
      case "crescent":
        ctx.moveTo(-w, h * .45);
        ctx.quadraticCurveTo(0, -h * 1.7, w, h * .45);
        ctx.quadraticCurveTo(0, -h * .55, -w, h * .45); break;
      case "slit": ctx.roundRect(-w, -h * .28, w * 2, h * .56, h * .28); break;
    }
    ctx.closePath();
    ctx.restore();
    return;
  }
  ctx.moveTo(-hw, 0);
  ctx.bezierCurveTo(-hw, -topH * K, -hw * K, -topH, 0, -topH);
  ctx.bezierCurveTo(hw * K, -topH, hw, -topH * K, hw, 0);
  ctx.bezierCurveTo(hw, botH * K, hw * K, botH, 0, botH);
  ctx.bezierCurveTo(-hw * K, botH, -hw, botH * K, -hw, 0);
  ctx.closePath();
  ctx.restore();
}

function heartPath(ctx: CanvasRenderingContext2D, s: number) {
  ctx.beginPath();
  ctx.moveTo(0, s * 0.42);
  ctx.bezierCurveTo(-s * 1.05, -s * 0.12, -s * 0.5, -s * 0.95, 0, -s * 0.38);
  ctx.bezierCurveTo(s * 0.5, -s * 0.95, s * 1.05, -s * 0.12, 0, s * 0.42);
  ctx.closePath();
}

function spiralPath(ctx: CanvasRenderingContext2D, radius: number, angle: number) {
  const turns = 2.3;
  const max = turns * Math.PI * 2;
  ctx.beginPath();
  for (let i = 0; i <= 48; i++) {
    const t = (i / 48) * max;
    const r = (t / max) * radius;
    const x = Math.cos(t + angle) * r;
    const y = Math.sin(t + angle) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
}

function sparklePath(ctx: CanvasRenderingContext2D, x: number, y: number, s: number) {
  ctx.beginPath();
  ctx.moveTo(x, y - s);
  ctx.quadraticCurveTo(x, y, x + s, y);
  ctx.quadraticCurveTo(x, y, x, y + s);
  ctx.quadraticCurveTo(x, y, x - s, y);
  ctx.quadraticCurveTo(x, y, x, y - s);
  ctx.closePath();
}

const SPARKLES: [number, number, number][] = [
  [-27, -9, 1],
  [26, -10, 0.8],
  [-21, 10, 0.65],
  [28, 8, 0.9],
];

export function drawEyes(ctx: CanvasRenderingContext2D, ratio: number, f: EyeFrame) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.translate(CANVAS_W / 2, CANVAS_H / 2);
  ctx.scale(f.scale, f.scale);

  const dx = f.lookX * MAX_SHIFT_X;
  const dy = f.lookY * MAX_SHIFT_Y;
  const glow = Math.max(0, f.glow * f.glowIntensity);
  const [gr, gg, gb] = f.glowColor;
  const glowCss = `rgba(${gr | 0}, ${gg | 0}, ${gb | 0}, ${Math.min(0.95, 0.55 + glow * 0.3)})`;
  const blur = (4 + glow * 7) * ratio * f.scale;
  const special = Math.max(f.spiral, f.chevron, f.heart);

  // ── blush (behind everything)
  if (f.blush > 0.01) {
    ctx.save();
    ctx.shadowColor = `rgba(244, 114, 182, ${0.6 * f.blush})`;
    ctx.shadowBlur = 6 * ratio;
    ctx.fillStyle = `rgba(244, 114, 182, ${0.42 * f.blush})`;
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.ellipse(side * (SPACING / 2 + 6) + dx * 0.5, EYE_H * 0.42 + dy * 0.5, 4.2, 2.1, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  ctx.shadowColor = glowCss;
  ctx.shadowBlur = blur;

  // ── the normal eyes
  if (special < 0.99) {
    const grad = ctx.createLinearGradient(0, -EYE_H / 2, 0, EYE_H / 2);
    grad.addColorStop(0, "rgb(255,255,255)");
    grad.addColorStop(1, `rgb(${f.r | 0}, ${f.g | 0}, ${f.b | 0})`);
    ctx.fillStyle = grad;
    ctx.globalAlpha = 1 - special;
    for (const side of [-1, 1] as const) {
      // Looking sideways squashes the far eye a touch, which reads as depth.
      const squash = 1 - Math.abs(f.lookX) * 0.08 * (side * Math.sign(f.lookX) < 0 ? 1 : 0);
      ctx.save();
      ctx.translate(side * (SPACING / 2) + dx, dy);
      ctx.scale(squash, 1);
      eyePath(ctx, f, side);
      ctx.fill();
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  // ── hearts
  if (f.heart > 0.01) {
    ctx.save();
    ctx.globalAlpha = f.heart;
    ctx.shadowColor = `rgba(232, 121, 249, 0.85)`;
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(side * (SPACING / 2) + dx, dy);
      const g = ctx.createLinearGradient(0, -6, 0, 6);
      g.addColorStop(0, "#fdf4ff");
      g.addColorStop(1, "#f0abfc");
      ctx.fillStyle = g;
      heartPath(ctx, 7.2 * (0.6 + 0.4 * f.heart));
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  // ── dizzy spirals (each eye spins its own way)
  if (f.spiral > 0.01) {
    ctx.save();
    ctx.globalAlpha = f.spiral;
    ctx.strokeStyle = `rgb(${f.r | 0}, ${f.g | 0}, ${f.b | 0})`;
    ctx.lineWidth = 1.5;
    ctx.lineCap = "round";
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(side * (SPACING / 2) + dx, dy);
      spiralPath(ctx, 6, f.spiralAngle * side);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  // ── squeezed >_<
  if (f.chevron > 0.01) {
    ctx.save();
    ctx.globalAlpha = f.chevron;
    ctx.strokeStyle = "rgb(255,255,255)";
    ctx.lineWidth = 2.1;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const w = 3.6;
    const h = 4.6;
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(side * (SPACING / 2) + dx * 0.4, dy * 0.4);
      ctx.beginPath();
      // Points inwards: ">" on the left, "<" on the right.
      ctx.moveTo(side * w, -h);
      ctx.lineTo(-side * w, 0);
      ctx.lineTo(side * w, h);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  // ── sparkles
  if (f.sparkle > 0.01) {
    ctx.save();
    ctx.globalAlpha = Math.min(1, f.sparkle);
    ctx.fillStyle = "#faf5ff";
    ctx.shadowColor = glowCss;
    for (const [x, y, k] of SPARKLES) {
      sparklePath(ctx, x * (0.85 + 0.15 * f.sparkle), y, 2.6 * k * f.sparkle);
      ctx.fill();
    }
    ctx.restore();
  }
}
