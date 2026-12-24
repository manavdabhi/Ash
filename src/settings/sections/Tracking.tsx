import { ExeList, Row, Section, Select, Stepper, Toggle } from "../controls";
import { useSettings } from "../useSettings";

export function Activity() {
  const s = useSettings((st) => st.settings)!;
  const update = useSettings((st) => st.update);
  const a = s.activity;
  return (
    <>
      <Section
        title="Activity tracking"
        hint="Ash records only which app is in front and for how long (and the window title if you allow it). Never keystrokes, screenshots or window contents."
      >
        <Row label="Track screen time">
          <Toggle value={a.enabled} onChange={(v) => update((x) => void (x.activity.enabled = v))} />
        </Row>
        <Row label="Store window titles" hint="Off: only the app name and time are saved.">
          <Toggle value={a.trackTitles} onChange={(v) => update((x) => void (x.activity.trackTitles = v))} />
        </Row>
        <Row label="Idle after" hint="No keyboard or mouse input for this long stops the clock (and the eyes get sleepy).">
          <Stepper value={a.idleMinutes} min={1} max={60} suffix=" min" onChange={(v) => update((x) => void (x.activity.idleMinutes = v))} />
        </Row>
      </Section>
      <Section title="Break nudge">
        <Row label="Remind me to take a break">
          <Toggle value={a.breakNudge} onChange={(v) => update((x) => void (x.activity.breakNudge = v))} />
        </Row>
        <Row label="After continuous screen time of" hint="Then again every 30 minutes until you take a break.">
          <Stepper value={a.breakMinutes} min={15} max={300} step={5} suffix=" min" onChange={(v) => update((x) => void (x.activity.breakMinutes = v))} />
        </Row>
      </Section>
      <Section title="Focus" hint="The eyes narrow into the focused look after a long stretch in a work app.">
        <Row label="Focused after">
          <Stepper value={a.focusMinutes} min={5} max={240} step={5} suffix=" min" onChange={(v) => update((x) => void (x.activity.focusMinutes = v))} />
        </Row>
        <div className="s-block">
          <div className="s-row__label">Work apps</div>
          <ExeList value={a.workApps} onChange={(v) => update((x) => void (x.activity.workApps = v))} />
        </div>
      </Section>
      <Section title="Excluded apps" hint="Never recorded, not even their names.">
        <div className="s-block">
          <ExeList value={a.excludeApps} onChange={(v) => update((x) => void (x.activity.excludeApps = v))} placeholder="e.g. KeePass.exe" />
        </div>
      </Section>
    </>
  );
}

export function Clipboard() {
  const s = useSettings((st) => st.settings)!;
  const update = useSettings((st) => st.update);
  const c = s.clipboard;
  return (
    <>
      <Section
        title="Clipboard history"
        hint="History never leaves this PC. Anything a password manager marks as private is skipped automatically."
      >
        <Row label="Keep clipboard history">
          <Toggle value={c.enabled} onChange={(v) => update((x) => void (x.clipboard.enabled = v))} />
        </Row>
        <Row label="History size" hint="Pinned entries don't count and are always kept.">
          <Stepper value={c.historySize} min={5} max={500} step={5} onChange={(v) => update((x) => void (x.clipboard.historySize = v))} />
        </Row>
        <Row label="Keep history after restart" hint="Off: unpinned entries are forgotten each time Ash starts.">
          <Toggle value={c.keepAfterRestart} onChange={(v) => update((x) => void (x.clipboard.keepAfterRestart = v))} />
        </Row>
      </Section>
      <Section title="Excluded apps" hint="Copies made while one of these apps owns the clipboard are never stored.">
        <div className="s-block">
          <ExeList value={c.excludeApps} onChange={(v) => update((x) => void (x.clipboard.excludeApps = v))} placeholder="e.g. Bitwarden.exe" />
        </div>
      </Section>
    </>
  );
}

export function System() {
  const s = useSettings((st) => st.settings)!;
  const update = useSettings((st) => st.update);
  const y = s.system;
  const rows: [Exclude<keyof typeof y, "efficiency">, string, string][] = [
    ["mediaBanners", "Song changes", "A short banner when the track changes."],
    ["batteryBanners", "Battery", "At 20% and 10%, and when fully charged."],
    ["networkBanners", "Wi-Fi / internet", "When you go offline and when you're back."],
    ["downloadBanners", "Downloads", "When a new file finishes in your Downloads folder."],
    ["diskWarning", "Low disk space", "When the system drive drops below 10% free."],
    ["clipboardFileBanners", "Files copied", "When you copy files in Explorer."],
    ["volumeHud", "Volume bar", "Shows on the island when the volume changes. Drag it or scroll on it."],
  ];
  return (
    <>
    <Section title="Power" hint="Tucked away, behind a fullscreen app, or with the screen off or locked, Ash always sleeps.">
      <Row label="Save power" hint="Fewer frames and glances, and Ash slows down while you leave it alone. Nothing freezes: the bars and eyes still follow the music. &quot;Automatic&quot; means in Windows' battery saver and on PCs with little memory.">
        <Select
          value={y.efficiency}
          options={[
            { value: "auto", label: "Automatic" },
            { value: "always", label: "Always" },
            { value: "off", label: "Never" },
          ]}
          onChange={(v) => update((x) => void (x.system.efficiency = v))}
        />
      </Row>
    </Section>
    <Section title="Music" hint="While a song plays, Ash listens to what your speakers play (never the microphone) so the bars and eyes follow it. The sound is used that instant and never kept.">
      <Row label="Find lyrics online" hint="Sends the song's title and artist to lrclib.net and keeps what it finds. Only while the Music card is open. Off, Ash only uses .lrc files in its lyrics folder. This is the only thing Ash itself sends to the internet.">
        <Toggle value={s.media.findLyrics} onChange={(v) => update((x) => void (x.media.findLyrics = v))} />
      </Row>
    </Section>
    <Section title="Bluetooth" hint="Only paired devices, only on this PC. Ash reads their names and charge, never sound.">
      <Row label="Show Bluetooth devices">
        <Toggle value={s.bluetooth.enabled} onChange={(v) => update((x) => void (x.bluetooth.enabled = v))} />
      </Row>
      <Row label="Tell me when one connects" hint="With its charge: left, right and case where the earbuds say so.">
        <Toggle value={s.bluetooth.connectBanner} onChange={(v) => update((x) => void (x.bluetooth.connectBanner = v))} />
      </Row>
      <Row label="Warn when one runs low" hint="Once at 20% and once at 10%.">
        <Toggle value={s.bluetooth.lowBanner} onChange={(v) => update((x) => void (x.bluetooth.lowBanner = v))} />
      </Row>
      <Row label="Read left, right and case" hint="Talks to the earbuds themselves. Turn this off if their own Windows app can't connect while Ash runs.">
        <Toggle value={s.bluetooth.buds} onChange={(v) => update((x) => void (x.bluetooth.buds = v))} />
      </Row>
    </Section>
    <Section title="Live Activity banners" hint="Banners queue one at a time and never stack.">
      {rows.map(([key, label, hint]) => (
        <Row key={key} label={label} hint={hint}>
          <Toggle value={y[key]} onChange={(v) => update((x) => void (x.system[key] = v))} />
        </Row>
      ))}
    </Section>
    </>
  );
}
