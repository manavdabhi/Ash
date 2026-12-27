import { Row, Section, Stepper, Toggle } from "../controls";
import { useSettings } from "../useSettings";

export function Reminders() {
  const s = useSettings((st) => st.settings)!;
  const update = useSettings((st) => st.update);
  const r = s.reminders;
  return (
    <>
      <Section
        title="Reminders & countdowns"
        hint="Type them in the Calendar card: “call Ammi at 6pm”, “drink water in 20 min”, “stretch every day at 11am”, “exam on 20 Nov”, “Ali's birthday 3 March yearly”."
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
