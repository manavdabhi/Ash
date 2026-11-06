import { HotkeyInput, Row, Section, Slider, Stepper, Toggle } from "../controls";
import { useSettings } from "../useSettings";

export function General() {
  const s = useSettings((st) => st.settings)!;
  const update = useSettings((st) => st.update);
  const g = s.general;
  const ashleyKey = /^(F1|F2)$/i.test(g.hotkey);
  return (
    <>
      <Section title="Startup">
        <Row label="Start with Windows" hint="Ash starts silently in the background when you sign in.">
          <Toggle value={g.autostart} onChange={(v) => update((x) => void (x.general.autostart = v))} />
        </Row>
        <Row label="Tray icon" hint="Open · Settings · Pause tracking · Quit, from the notification area.">
          <Toggle value={g.showTrayIcon} onChange={(v) => update((x) => void (x.general.showTrayIcon = v))} />
        </Row>
      </Section>
      <Section title="Hotkey">
        <Row
          label="Open / close the card"
          hint={
            ashleyKey ? (
              <span className="s-warn">F1 and F2 belong to Ashley — pick another key.</span>
            ) : (
              "Click, then press a key or combination. Esc cancels."
            )
          }
        >
          <HotkeyInput value={g.hotkey} onChange={(v) => update((x) => void (x.general.hotkey = v))} />
        </Row>
      </Section>
      <Section title="Position">
        <Row label="Distance from the top" hint="Logical pixels between the screen edge and the pill.">
          <Slider value={g.offsetY} min={0} max={60} step={1} format={(v) => `${v}px`} onChange={(v) => update((x) => void (x.general.offsetY = v))} />
        </Row>
        <Row label="Horizontal offset" hint="Nudge the pill left or right of the centre.">
          <Stepper value={g.offsetX} min={-600} max={600} step={10} suffix="px" onChange={(v) => update((x) => void (x.general.offsetX = v))} />
        </Row>
        <Row label="Hide during fullscreen apps" hint="Games, videos and presentations on the main screen.">
          <Toggle value={g.hideInFullscreen} onChange={(v) => update((x) => void (x.general.hideInFullscreen = v))} />
        </Row>
        <Row label="Sleepy eyes after midnight" hint="Until 5 AM.">
          <Toggle value={g.lateNightSleepy} onChange={(v) => update((x) => void (x.general.lateNightSleepy = v))} />
        </Row>
      </Section>
    </>
  );
}

export function Appearance() {
  const s = useSettings((st) => st.settings)!;
  const update = useSettings((st) => st.update);
  const a = s.appearance;
  return (
    <Section title="Look & feel" hint="Changes apply instantly to the pill.">
      <Row label="Glass opacity" hint="How solid the black glass looks.">
        <Slider value={a.glassOpacity} min={0.6} max={1} step={0.01} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => update((x) => void (x.appearance.glassOpacity = v))} />
      </Row>
      <Row label="Glow intensity">
        <Slider value={a.glowIntensity} min={0} max={1.6} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => update((x) => void (x.appearance.glowIntensity = v))} />
      </Row>
      <Row label="Pill size">
        <Slider value={a.pillScale} min={0.8} max={1.3} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => update((x) => void (x.appearance.pillScale = v))} />
      </Row>
      <Row label="Reduce motion" hint="Shorter, calmer animations; no idle drifting.">
        <Toggle value={a.reduceMotion} onChange={(v) => update((x) => void (x.appearance.reduceMotion = v))} />
      </Row>
    </Section>
  );
}
