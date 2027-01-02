import { useEffect, useRef } from "react";
import type { EyePreset } from "@/bindings/EyePreset";
import { CANVAS_H, CANVAS_W, drawEyes } from "@/components/eyes/renderer";
import { parseHex } from "@/lib/format";

export function EyePreview({ preset, accent }: { preset: EyePreset; accent: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const context = canvas.current?.getContext("2d");
    if (!context) return;
    drawEyes(context, 2, {
      preset, open: 1, top: 1, bottom: 1, width: 1, tilt: 0, lookX: 0, lookY: 0,
      glow: 0.8, scale: 1, blink: 1, r: 237, g: 233, b: 254,
      spiral: 0, spiralAngle: 0, chevron: 0, heart: 0, blush: 0, sparkle: 0,
      glowIntensity: 1, glowColor: parseHex(accent) ?? [167, 139, 250],
    });
  }, [accent, preset]);
  return <canvas ref={canvas} width={CANVAS_W * 2} height={CANVAS_H * 2}
    style={{ width: CANVAS_W, height: CANVAS_H }} aria-hidden="true" />;
}
