// Settings → Web & accounts: signing in once for every page inside Ash, the ad
// blocker, and how websites look.

import { RefreshCw, UserRoundPlus } from "lucide-react";
import { useEffect, useState } from "react";
import type { Accounts } from "@/bindings/Accounts";
import type { Shield } from "@/bindings/Shield";
import { AppBadge } from "@/components/ui/AppBadge";
import { api, EV, on } from "@/lib/backend";
import { ago } from "@/lib/format";
import { ConfirmButton, Row, Section, Toggle } from "../controls";
import { useSettings } from "../useSettings";

export function Web() {
  const s = useSettings((st) => st.settings)!;
  const update = useSettings((st) => st.update);
  const toast = useSettings((st) => st.showToast);
  const [who, setWho] = useState<Accounts | null>(null);
  const [shield, setShield] = useState<Shield | null>(null);

  useEffect(() => {
    api.accounts().then(setWho).catch(() => {});
    const look = () => api.shield().then(setShield).catch(() => {});
    look();
    const t = window.setInterval(look, 4000);
    const off = [on<Accounts>(EV.accounts, setWho), on<Shield>(EV.shield, setShield)];
    return () => {
      window.clearInterval(t);
      off.forEach((f) => f());
    };
  }, []);

  const open = (which: "google" | "spotify", out = false) => api.accountOpen(which, out).catch((e) => toast(String(e)));
  const google = who?.google ?? [];

  return (
    <>
      <Section
        title="Your accounts"
        hint="Sign in here once, and every website, song and video you open in Ash knows you. The sign-in window is Google's or Spotify's own: Ash can't see your password. The sign-ins stay on this PC. Apps installed on Windows keep their own sign-in."
      >
        {google.map((mail) => (
          <Row key={mail} label={mail} hint="Google">
            <AppBadge name={mail} accent="#4285f4" size={24} />
          </Row>
        ))}
        <Row label={google.length ? "Another Google account" : "Google"} hint="For YouTube, YouTube Music, Gmail, Drive and the rest. On other sites, “Sign in with Google” then takes one click.">
          <button className="s-btn" disabled={who?.signingIn} onClick={() => open("google")}>
            <UserRoundPlus size={13} /> {who?.signingIn ? "Signing in…" : google.length ? "Add" : "Sign in"}
          </button>
          {google.length ? <ConfirmButton label="Sign out" onConfirm={() => open("google", true)} /> : null}
        </Row>
        <Row label="Spotify" hint={who?.spotify ? "Signed in" : "Needed to play whole songs from Spotify links."}>
          {who?.spotify ? (
            <ConfirmButton label="Sign out" onConfirm={() => open("spotify", true)} />
          ) : (
            <button className="s-btn" disabled={who?.signingIn} onClick={() => open("spotify")}>
              <UserRoundPlus size={13} /> Sign in
            </button>
          )}
        </Row>
        <Row label="Sign out everywhere" hint="Closes all pages in Ash and deletes their sign-ins and stored files from this PC, other websites' too.">
          <ConfirmButton
            label="Sign out"
            onConfirm={() =>
              api
                .pagesForget()
                .then(() => toast("Signed out everywhere"))
                .catch((e) => toast(String(e)))
            }
          />
        </Row>
      </Section>

      <Section
        title="Ad blocker"
        hint="For everything you open inside Ash: ads, trackers, cookie questions and pop-ups. It uses the same public lists as uBlock Origin. Ads that a site builds into the video or song itself (live streams on Twitch, free Spotify) can't be taken out."
      >
        <Row label="Block ads and trackers" hint={shield && s.web.blockAds ? `${shield.blocked.toLocaleString("en-US")} stopped since Ash started` : undefined}>
          <Toggle value={s.web.blockAds} onChange={(v) => update((x) => void (x.web.blockAds = v))} />
        </Row>
        <Row label="Filter lists" hint={shield?.updating ? "Fetching…" : shield?.updated ? `Fetched ${ago(shield.updated)}. New ones come every three days.` : "They're fetched shortly after Ash starts."}>
          <button className="s-btn" disabled={shield?.updating} onClick={() => api.shieldUpdate().catch((e) => toast(String(e)))}>
            <RefreshCw size={13} /> Fetch now
          </button>
        </Row>
      </Section>

      <Section title="Websites">
        <Row label="Ash's looks" hint="Websites come dark, with Ash's font and colours. If one looks wrong, the sparkles button above it gives it its own looks back.">
          <Toggle value={s.web.dark} onChange={(v) => update((x) => void (x.web.dark = v))} />
        </Row>
      </Section>
    </>
  );
}
