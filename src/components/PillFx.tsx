// Whole-pill body language (squish, wobble, jump, head-shake…) and the little
// particles that float off it (Zz, notes, sparks, hearts). Springs only, and
// transform/opacity only. Nothing here runs unless a reaction triggers it.

import { Heart, Music2, Sparkle, Zap } from "lucide-react";
import { animate, motion, useMotionValue, type MotionValue } from "motion/react";
import { useEffect, type ReactNode } from "react";
import { removeParticle, usePersonality, type FxName, type Particle } from "@/personality/store";

type Mv = MotionValue<number>;

function spring(mv: Mv, to: number, velocity: number, stiffness: number, damping: number) {
  return animate(mv, to, { type: "spring", velocity, stiffness, damping });
}

/** Set a value instantly, then spring back to rest (a squash-and-stretch hit). */
function hit(mv: Mv, from: number, to: number, stiffness: number, damping: number) {
  mv.set(from);
  return spring(mv, to, 0, stiffness, damping);
}

function run(name: FxName, v: { x: Mv; y: Mv; rotate: Mv; sx: Mv; sy: Mv }) {
  switch (name) {
    case "squish":
      hit(v.sx, 1.07, 1, 520, 11);
      hit(v.sy, 0.88, 1, 520, 11);
      break;
    case "bounce":
      spring(v.y, 0, 160, 420, 11);
      hit(v.sy, 1.06, 1, 500, 12);
      break;
    case "wobble":
      spring(v.rotate, 0, 160, 220, 3.2);
      break;
    case "jump":
      spring(v.y, 0, 230, 520, 13);
      hit(v.sy, 1.08, 1, 520, 13);
      break;
    case "headshake":
      spring(v.x, 0, 260, 650, 7);
      break;
    case "squeeze":
      spring(v.sx, 1.08, 0, 420, 24);
      spring(v.sy, 0.84, 0, 420, 24);
      break;
    case "unsqueeze":
      spring(v.sx, 1, -2, 520, 8);
      spring(v.sy, 1, 3, 520, 8);
      break;
    case "stretchY":
      spring(v.sy, 1.14, 0, 60, 12);
      spring(v.sx, 0.97, 0, 60, 12);
      window.setTimeout(() => {
        spring(v.sy, 1, 0, 220, 14);
        spring(v.sx, 1, 0, 220, 14);
      }, 1300);
      break;
    // Pressed: lifts a touch towards you (the reference island's anticipation).
    case "press":
      spring(v.sx, 1.035, 0, 900, 40);
      spring(v.sy, 1.035, 0, 900, 40);
      break;
    case "unpress":
      spring(v.sx, 1, 0, 700, 32);
      spring(v.sy, 1, 0, 700, 32);
      break;
    case "stretchX":
      hit(v.sx, 1.1, 1, 300, 9);
      hit(v.sy, 0.94, 1, 300, 9);
      break;
  }
}

export function PillFx({ children, notch = false }: { children: ReactNode; notch?: boolean }) {
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const rotate = useMotionValue(0);
  const sx = useMotionValue(1);
  const sy = useMotionValue(1);
  const fx = usePersonality((s) => s.fx);

  useEffect(() => {
    if (fx) run(fx.name, { x, y, rotate, sx, sy });
  }, [fx, x, y, rotate, sx, sy]);

  return (
    <motion.div className="pill-fx" style={{ x, y: notch ? 0 : y, rotate, scaleX: sx, scaleY: sy, transformOrigin: notch ? "50% 0" : "50% 50%" }}>
      {children}
    </motion.div>
  );
}

const ICON = { note: Music2, spark: Sparkle, heart: Heart, zap: Zap };

function ParticleView({ p }: { p: Particle }) {
  const Icon = p.kind === "z" ? null : ICON[p.kind];
  return (
    <motion.span
      className={`particle particle--${p.kind}`}
      initial={{ x: p.x, y: p.y, opacity: 0, scale: 0.4, rotate: 0 }}
      animate={{
        x: p.x + p.dx,
        y: p.y + p.dy,
        opacity: [0, 1, 1, 0],
        scale: 1,
        rotate: p.rotate,
      }}
      transition={{
        x: { type: "spring", stiffness: 22, damping: 9, delay: p.delay },
        y: { type: "spring", stiffness: 22, damping: 9, delay: p.delay },
        scale: { type: "spring", stiffness: 300, damping: 14, delay: p.delay },
        rotate: { type: "spring", stiffness: 40, damping: 10, delay: p.delay },
        opacity: { duration: p.kind === "z" ? 2.2 : 1.5, times: [0, 0.15, 0.6, 1], delay: p.delay },
      }}
      onAnimationComplete={() => removeParticle(p.id)}
    >
      {Icon ? <Icon size={p.size} strokeWidth={2.2} fill={p.kind === "heart" ? "currentColor" : "none"} /> : <b style={{ fontSize: p.size }}>z</b>}
    </motion.span>
  );
}

/** Particles float from the pill's right side (or both sides for sparks). */
export function Particles({ halfWidth, centerY }: { halfWidth: number; centerY: number }) {
  const particles = usePersonality((s) => s.particles);
  if (particles.length === 0) return null;
  return (
    <div className="particles" style={{ top: centerY }}>
      {particles.map((p) => (
        <span
          key={p.id}
          className="particle-anchor"
          style={{ left: p.kind === "z" || p.kind === "note" ? halfWidth - 14 : Math.sign(p.dx) * (halfWidth - 30) }}
        >
          <ParticleView p={p} />
        </span>
      ))}
    </div>
  );
}
