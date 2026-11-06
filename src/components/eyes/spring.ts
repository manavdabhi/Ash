// A minimal damped-spring integrator for the eyes' parameters. Each parameter
// is its own spring; the renderer runs only while at least one is moving, so
// the eyes cost nothing at rest.

export interface SpringConfig {
  stiffness: number;
  damping: number;
  mass?: number;
}

export class Spring {
  value: number;
  velocity = 0;
  target: number;
  config: SpringConfig;

  constructor(value: number, config: SpringConfig) {
    this.value = value;
    this.target = value;
    this.config = config;
  }

  to(target: number, config?: SpringConfig) {
    this.target = target;
    if (config) this.config = config;
  }

  /** Add velocity (for bounces and pulses). */
  kick(v: number) {
    this.velocity += v;
  }

  /** Advance by `dt` seconds; returns true while still moving. */
  step(dt: number): boolean {
    const { stiffness: k, damping: c, mass = 1 } = this.config;
    // Sub-step for stability with stiff springs and long frames.
    const steps = Math.max(1, Math.ceil(dt / (1 / 240)));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) {
      const force = -k * (this.value - this.target) - c * this.velocity;
      this.velocity += (force / mass) * h;
      this.value += this.velocity * h;
    }
    // Rest thresholds are far below a visible change (< 0.01 px on screen),
    // so the renderer can stop as early as possible.
    if (Math.abs(this.velocity) < 0.01 && Math.abs(this.value - this.target) < 0.002) {
      this.value = this.target;
      this.velocity = 0;
      return false;
    }
    return true;
  }
}

/** Common feels. */
export const SOFT: SpringConfig = { stiffness: 120, damping: 18 };
export const GAZE: SpringConfig = { stiffness: 260, damping: 24 };
export const BLINK: SpringConfig = { stiffness: 1500, damping: 46 };
export const BOUNCE: SpringConfig = { stiffness: 420, damping: 12 };
