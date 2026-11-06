// Draws the two eyes on a canvas from a set of numeric parameters.
// Shapes are built from cubic curves so moods morph smoothly (round → flat
// lid → ^ ^) instead of swapping images.

export interface EyeFrame {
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
  /** Multiplies glow (appearance setting). */
  glowIntensity: number;
  /** Optional tint for the glow (album art accent). */
  glowColor: [number, number, number];
}

// Base geometry in CSS px for a 56×26 canvas.
const EYE_W = 6.6;
const EYE_H = 13;
const SPACING = 17;
const MAX_SHIFT_X = 4.5;
const MAX_SHIFT_Y = 3;
const K = 0.74; // curve "squareness": 0.55 = ellipse, ~0.9 = rounded rectangle

function eyePath(ctx: CanvasRenderingContext2D, cx: number, cy: number, f: EyeFrame, side: -1 | 1) {
  const hw = (EYE_W * f.width) / 2;
  const hh = (EYE_H * Math.max(0.04, f.open * f.blink)) / 2;
  const topH = hh * Math.max(0.05, f.top);
  const botH = hh * f.bottom;
  ctx.save();
  ctx.translate(cx, cy);
  // Positive tilt lowers the inner corners (left eye clockwise, right eye anticlockwise).
  ctx.rotate(-f.tilt * side);
  // Nudge lopsided shapes (flat lids, ^ ^) back towards the centre line.
  const shift = (topH - botH) / 2;
  ctx.translate(0, -shift * 0.15);
  ctx.beginPath();
  ctx.moveTo(-hw, 0);
  ctx.bezierCurveTo(-hw, -topH * K, -hw * K, -topH, 0, -topH);
  ctx.bezierCurveTo(hw * K, -topH, hw, -topH * K, hw, 0);
  ctx.bezierCurveTo(hw, botH * K, hw * K, botH, 0, botH);
  ctx.bezierCurveTo(-hw * K, botH, -hw, botH * K, -hw, 0);
  ctx.closePath();
  ctx.restore();
}

export function drawEyes(ctx: CanvasRenderingContext2D, cssW: number, cssH: number, ratio: number, f: EyeFrame) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.translate(cssW / 2, cssH / 2);
  ctx.scale(f.scale, f.scale);

  const dx = f.lookX * MAX_SHIFT_X;
  const dy = f.lookY * MAX_SHIFT_Y;
  const glow = Math.max(0, f.glow * f.glowIntensity);
  const [gr, gg, gb] = f.glowColor;

  ctx.shadowColor = `rgba(${gr}, ${gg}, ${gb}, ${Math.min(0.95, 0.55 + glow * 0.3)})`;
  ctx.shadowBlur = (4 + glow * 7) * ratio * f.scale;

  const grad = ctx.createLinearGradient(0, -EYE_H / 2, 0, EYE_H / 2);
  grad.addColorStop(0, "rgb(255,255,255)");
  grad.addColorStop(1, `rgb(${f.r | 0}, ${f.g | 0}, ${f.b | 0})`);
  ctx.fillStyle = grad;

  for (const side of [-1, 1] as const) {
    // Looking sideways squashes the far eye a touch, which reads as depth.
    const squash = 1 - Math.abs(f.lookX) * 0.08 * (side * Math.sign(f.lookX) < 0 ? 1 : 0);
    ctx.save();
    ctx.translate(side * (SPACING / 2) + dx, dy);
    ctx.scale(squash, 1);
    eyePath(ctx, 0, 0, f, side);
    ctx.fill();
    ctx.restore();
  }
}
