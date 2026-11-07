import { Copy, Download, FolderOpen, Power } from "lucide-react";
import { useEffect, useState } from "react";
import { api, type AppInfo } from "@/lib/backend";
import { ConfirmButton, Row, Section, Stepper, Toggle } from "../controls";
import { useSettings } from "../useSettings";

export function Data() {
  const toast = useSettings((st) => st.showToast);
  const clear = (scope: Parameters<typeof api.clearData>[0], what: string) =>
    api
      .clearData(scope)
      .then(() => toast(`${what} cleared`))
      .catch((e) => toast(String(e)));
  return (
    <>
      <Section title="Your data" hint="Everything Ash stores lives in one folder on this PC. Nothing is ever uploaded.">
        <Row label="Export everything" hint="Activity, clipboard, shelf, prayer record and settings as one JSON file.">
          <button
            className="s-btn"
            onClick={() =>
              api
                .exportData()
                .then((p) => p && toast(`Saved to ${p}`))
                .catch((e) => toast(String(e)))
            }
          >
            <Download size={13} /> Export JSON…
          </button>
        </Row>
        <Row label="Open data folder">
          <button className="s-btn" onClick={() => api.openDataFolder()}>
            <FolderOpen size={13} /> Open
          </button>
        </Row>
      </Section>
      <Section title="Clear data">
        <Row label="Screen-time history">
          <ConfirmButton label="Clear" onConfirm={() => clear("activity", "Screen-time history")} />
        </Row>
        <Row label="Clipboard history" hint="Including pinned entries.">
          <ConfirmButton label="Clear" onConfirm={() => clear("clipboard", "Clipboard history")} />
        </Row>
        <Row label="Shelf">
          <ConfirmButton label="Clear" onConfirm={() => clear("shelf", "Shelf")} />
        </Row>
        <Row label="Reminders & focus history">
          <ConfirmButton label="Clear" onConfirm={() => clear("reminders", "Reminders & focus history")} />
        </Row>
        <Row label="Prayer record">
          <ConfirmButton label="Clear" onConfirm={() => clear("salah", "Prayer record")} />
        </Row>
        <Row label="Everything">
          <ConfirmButton danger label="Clear all data" onConfirm={() => clear("all", "All data")} />
        </Row>
      </Section>
    </>
  );
}

const SNIPPET = (port: number) => `# Python (pip install websocket-client)
from websocket import create_connection
ash = create_connection("ws://127.0.0.1:${port}")
ash.send('{"state": "listening"}')   # listening | thinking | working | done | idle
print(ash.recv())                     # {"ok":true}`;

export function About() {
  const s = useSettings((st) => st.settings)!;
  const update = useSettings((st) => st.update);
  const toast = useSettings((st) => st.showToast);
  const [info, setInfo] = useState<AppInfo | null>(null);
  useEffect(() => {
    api.appInfo().then(setInfo).catch(() => {});
  }, []);
  return (
    <>
      <Section
        title="Ashley hook"
        hint="Ashley (or any local program) can tell Ash's eyes what she's doing. Bound to 127.0.0.1 only; browser pages are refused."
      >
        <Row label="Listen for Ashley">
          <Toggle value={s.ashley.enabled} onChange={(v) => update((x) => void (x.ashley.enabled = v))} />
        </Row>
        <Row label="Port" hint="Changes apply the next time Ash starts.">
          <Stepper value={s.ashley.port} min={1024} max={65535} onChange={(v) => update((x) => void (x.ashley.port = v))} />
        </Row>
        <div className="s-block">
          <pre className="s-code">{SNIPPET(s.ashley.port)}</pre>
          <button
            className="s-btn"
            onClick={() => navigator.clipboard?.writeText(SNIPPET(s.ashley.port)).then(() => toast("Copied"))}
          >
            <Copy size={13} /> Copy example
          </button>
        </div>
      </Section>
      <Section title="About Ash">
        <Row label="Version">
          <span className="s-mono">{info?.version ?? "…"}</span>
        </Row>
        <Row label="Data folder">
          <span className="s-mono s-ellipsis" title={info?.dataDir}>
            {info?.dataDir ?? "…"}
          </span>
        </Row>
        <Row label="Credits" hint="Prayer times: a port of the Adhan algorithm (MIT). City list: GeoNames (CC BY 4.0).">
          <span />
        </Row>
        <Row label="Quit Ash" hint="Ash will start again with Windows if autostart is on.">
          <button className="s-btn s-btn--danger" onClick={() => api.quit()}>
            <Power size={13} /> Quit
          </button>
        </Row>
      </Section>
    </>
  );
}
