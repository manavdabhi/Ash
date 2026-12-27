import { MotionConfig } from "motion/react";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Warmup } from "@/components/card/Warmup";
import { Pill } from "@/components/Pill";
import { useData } from "@/store/data";
import "@fontsource/courier-prime/latin-400.css";
import "@fontsource/courier-prime/latin-ext-400.css";
import "@/styles/tokens.css";
import "@/styles/overlay.css";
import "@/styles/island.css";
import "@/styles/desk.css";
import "@fontsource/kalam/latin-400.css";
import "@/styles/board.css";
import "@/styles/files.css";
import { startOverlay } from "./controller";

function OverlayApp() {
  const reduce = useData((s) => s.settings?.appearance.reduceMotion ?? false);
  return (
    <MotionConfig reducedMotion={reduce ? "always" : "never"}>
      <Pill />
      <Warmup />
    </MotionConfig>
  );
}

startOverlay();
// Overlay: no text selection, no browser context menu, no zoom.
document.addEventListener("contextmenu", (e) => e.preventDefault());
document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && ["+", "-", "=", "0", "r", "p", "f", "g"].includes(e.key.toLowerCase())) e.preventDefault();
  if (e.key === "F5" || e.key === "F7") e.preventDefault();
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <OverlayApp />
  </StrictMode>,
);
