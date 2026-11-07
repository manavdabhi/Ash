import { Row, Section, Stepper, Toggle } from "../controls";
import { useSettings } from "../useSettings";

export function FocusReminders() {
  const s = useSettings((st) => st.settings)!;
  const update = useSettings((st) => st.update);
  const f = s.focus;
  const r = s.reminders;
  return (
    <>
      <Section
        title="Focus timer"
        hint="Hover over the pill and scroll to choose minutes, then click (or just wait) to start. Scrolling on a running timer adds or removes 5 minutes. Also in the Today card."
      >
        <Row label="First scroll starts at">
          <Stepper value={f.defaultMinutes} min={5} max={180} step={5} suffix=" min" onChange={(v) => update((x) => void (x.focus.defaultMinutes = v))} />
        </Row>
        <Row label="Hold quiet banners while focusing" hint="Songs, downloads and nudges wait until you're done. Prayer times, reminders and battery alerts still come through.">
          <Toggle value={f.holdBanners} onChange={(v) => update((x) => void (x.focus.holdBanners = v))} />
        </Row>
        <Row label="Soft chime when a session ends">
          <Toggle value={f.chime} onChange={(v) => update((x) => void (x.focus.chime = v))} />
        </Row>
      </Section>
      <Section
        title="Reminders & countdowns"
        hint="Type them in the Today card: “call Ammi at 6pm”, “drink water in 20 min”, “stretch every day at 11am”, “exam on 20 Nov”, “Ali's birthday 3 March yearly”."
      >
        <Row label="Soft chime with reminders">
          <Toggle value={r.chime} onChange={(v) => update((x) => void (x.reminders.chime = v))} />
        </Row>
        <Row label="Countdowns announce the day at" hint="“Today: Exam” shows up at this hour on the day.">
          <Stepper value={r.countdownHour} min={0} max={23} suffix=":00" onChange={(v) => update((x) => void (x.reminders.countdownHour = v))} />
        </Row>
      </Section>
    </>
  );
}
