import { EyePreview } from "../EyePreview";
import { readoutOptions, eyeOptions } from "@/lib/island";
import { Check } from "lucide-react";
import { palettes, themeStyle } from "@/lib/theme";
import { HotkeyInput, Row, Section, Select, Slider, Stepper, Toggle } from "../controls";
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
      <Section title="Place" hint="Or do it by hand: hold the pill and slide it. Up a little sticks it to the top, all the way up tucks it away, pulling down brings it back.">
        <Row label="Style" hint="Floating just below the edge, or hanging from it like a notch.">
          <Select
            value={g.dock}
            options={[
              { value: "floating", label: "Floating pill" },
              { value: "notch", label: "Notch at the top" },
            ]}
            onChange={(v) => update((x) => void (x.general.dock = v))}
          />
        </Row>
        <Row label="Tuck away" hint="Hidden above the screen, clear of tabs and title bars. Rest the cursor at the top edge, at its place, and it peeks out.">
          <Toggle value={g.tucked} onChange={(v) => update((x) => void (x.general.tucked = v))} />
        </Row>
        <Row label="Distance from the top" hint="When floating.">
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
    <>
      <section className="theme-gallery" aria-label="Island themes">
        {palettes.map((p) => <button key={p.name} aria-pressed={p.accent === a.accent} style={themeStyle(p.accent)}
          onClick={() => update((x) => void (x.appearance.accent = p.accent))}>
          <span className="theme-scene" aria-hidden="true"><i className="theme-mini"><i /><i /></i></span>
          <span className="theme-caption">{p.name}{p.accent === a.accent && <Check size={14} />}</span>
        </button>)}
      </section>
      <Section title="Resting island">
        {(["leftReadout", "rightReadout"] as const).map((key) => <Row key={key} label={key === "leftReadout" ? "Left readout" : "Right readout"}>
          <Select value={a[key]} options={readoutOptions} onChange={(v) => update((x) => void (x.appearance[key] = v))} />
        </Row>)}
        <Row label="Island width"><Slider min={200} max={360} step={4} value={a.islandWidth} format={(v) => v + " px"} onChange={(v) => update((x) => void (x.appearance.islandWidth = v))} /></Row>
      </Section>
      <Section title="Eye preset">
        <div className="eye-presets">
          {eyeOptions.map(({ value, label }) => <button key={value} aria-pressed={a.eyePreset === value}
            onClick={() => update((x) => void (x.appearance.eyePreset = value))}>
            <EyePreview preset={value} accent={a.accent} />{label}
          </button>)}
        </div>
      </Section>
      <Section title="Island finish">
        <Row label="Custom color" hint="Tint the glass, controls and island lighting.">
          <label className="custom-color">{a.accent.toUpperCase()}<input type="color" aria-label="Custom color" value={a.accent}
            onChange={(e) => { const color = e.currentTarget.value; update((x) => void (x.appearance.accent = color)); }} /></label>
        </Row>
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
    </>
  );
}
