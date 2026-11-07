import { Row, Section, Slider, Toggle } from "../controls";
import { useSettings } from "../useSettings";

export function Personality() {
  const s = useSettings((st) => st.settings)!;
  const update = useSettings((st) => st.update);
  const p = s.personality;
  return (
    <>
      <Section title="Play" hint="Ash reacts to the cursor. It's only ever the eyes and the pill moving — no sounds, no popups.">
        <Row
          label="Playful reactions"
          hint="Stroke the pill to pet it, circle the eyes to make it dizzy, press and hold to squeeze, scroll on it to move its gaze, rest the cursor on it and it gets shy."
        >
          <Toggle value={p.playful} onChange={(v) => update((x) => void (x.personality.playful = v))} />
        </Row>
        <Row label="Liveliness" hint="How often Ash glances around and yawns.">
          <Slider
            value={p.liveliness}
            min={0.5}
            max={1.5}
            step={0.05}
            format={(v) => (v < 0.8 ? "Calm" : v > 1.2 ? "Lively" : "Balanced")}
            onChange={(v) => update((x) => void (x.personality.liveliness = v))}
          />
        </Row>
        <Row label="Nod along to music" hint="The eyes bob gently while something plays.">
          <Toggle value={p.vibeToMusic} onChange={(v) => update((x) => void (x.personality.vibeToMusic = v))} />
        </Row>
      </Section>
      <Section title="Day">
        <Row label="Daily greeting" hint="One “Good morning” banner the first time you're at the PC each day.">
          <Toggle value={p.greet} onChange={(v) => update((x) => void (x.personality.greet = v))} />
        </Row>
        <Row label="What should Ash call you?">
          <input
            className="s-input"
            value={p.name}
            maxLength={32}
            placeholder="Your name"
            onChange={(e) => update((x) => void (x.personality.name = e.target.value))}
          />
        </Row>
        <Row
          label="Time of day"
          hint="The glow shifts from dawn lilac to golden hour to a deep night violet, following your prayer times. After two hours without a break the eyes look a little tired."
        >
          <Toggle value={p.ambient} onChange={(v) => update((x) => void (x.personality.ambient = v))} />
        </Row>
      </Section>
    </>
  );
}
