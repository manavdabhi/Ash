// The very first start: hello, a name, and the four things worth knowing.

import { ArrowUpToLine, MousePointerClick, ShieldCheck, UserRound } from "lucide-react";
import { motion } from "motion/react";
import { useState, type FormEvent } from "react";
import { api } from "@/lib/backend";
import { useSettings } from "./useSettings";

const TIPS = [
  { icon: MousePointerClick, title: "Point at Ash, click, or press F3", text: "Pointing shows what's going on. A click opens the cards: music, messages, apps, websites, videos and more." },
  { icon: ArrowUpToLine, title: "In the way? Slide it up", text: "Hold it and slide. A little makes it a notch, all the way tucks it away. Rest the mouse at the top edge to get it back." },
  { icon: UserRound, title: "Add your accounts once", text: "Right-click opens the settings. Under Web & accounts, sign in to Google and Spotify for everything you open in Ash." },
  { icon: ShieldCheck, title: "It stays on this PC", text: "App times, clipboard and what you write are kept here only. Song titles are looked up online to find lyrics." },
];

export function Welcome({ onDone, onSettings }: { onDone: () => void; onSettings: () => void }) {
  const settings = useSettings((s) => s.settings);
  const [name, setName] = useState("");
  const keep = async () => {
    const said = name.trim();
    if (said && settings) {
      const saved = await api.saveSettings({ ...settings, personality: { ...settings.personality, name: said } }).catch(() => null);
      if (saved) useSettings.setState({ settings: saved });
    }
  };
  const go = async (e: FormEvent) => {
    e.preventDefault();
    await keep();
    onDone();
  };
  return (
    <form className="s-welcome" onSubmit={go}>
      <div className="s-welcome__face" aria-hidden>
        <i />
        <i />
      </div>
      <h1>Hi, I'm Ash.</h1>
      <p className="s-welcome__lead">I live at the top of your screen and keep you posted, quietly.</p>
      <label className="s-welcome__name">
        What should I call you?
        <input className="s-input" value={name} maxLength={32} placeholder="Your name (or leave it empty)" autoFocus onChange={(e) => setName(e.target.value)} />
      </label>
      <div className="s-welcome__tips">
        {TIPS.map((t, i) => (
          <motion.div key={t.title} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", stiffness: 420, damping: 34, delay: 0.08 + i * 0.05 }}>
            <t.icon size={17} />
            <b>{t.title}</b>
            <span>{t.text}</span>
          </motion.div>
        ))}
      </div>
      <div className="s-welcome__end">
        <button type="button" className="s-btn" onClick={() => keep().then(onSettings)}>
          Settings first
        </button>
        <button type="submit" className="s-btn s-btn--go" disabled={!settings}>
          Let's go
        </button>
      </div>
    </form>
  );
}
