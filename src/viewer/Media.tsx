// Films and music from this PC.

import { Brush, Gauge, Maximize, Pause, PictureInPicture2, Play, Repeat1, RotateCcw, RotateCw, SkipBack, SkipForward, Volume2, VolumeX } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { putPicture } from "@/board/store";
import { api } from "@/lib/backend";
import { setFull, showModule } from "@/overlay/controller";
import { useUi } from "@/store/ui";
import { SOUNDS } from "./kinds";
import { Dock, Pop, Row, Sep, Tool, useKeys } from "./parts";
import { mark, marked, replace, say, type Doc, type Room } from "./store";

class MediaRoom implements Room {
  exports?: Room["exports"];
  at: number;
  constructor(
    readonly url: string,
    doc: Doc,
  ) {
    this.at = marked<{ at: number }>(doc.info).at ?? 0;
  }
}

export async function open(doc: Doc): Promise<Room> {
  return new MediaRoom(await api.fileStream(doc.info.id), doc);
}

const clock = (s: number) => (Number.isFinite(s) ? `${s >= 3600 ? `${Math.floor(s / 3600)}:` : ""}${String(Math.floor(s / 60) % 60).padStart(s >= 3600 ? 2 : 1, "0")}:${String(Math.floor(s % 60)).padStart(2, "0")}` : "–:––");

export function View({ doc, room }: { doc: Doc; room: MediaRoom }) {
  const el = useRef<HTMLVideoElement>(null);
  const [now, setNow] = useState({ at: room.at, long: NaN, on: false, speed: 1, loud: 1, mute: false, loop: false });
  const [bad, setBad] = useState(false);
  const full = useUi((s) => s.full);
  const sound = SOUNDS.has(doc.info.ext);
  const v = () => el.current!;
  useEffect(() => {
    const e = el.current!;
    const keep = () => {
      room.at = e.currentTime;
      const near = e.duration - e.currentTime < 8;
      mark(doc.key, { at: near ? 0 : Math.floor(e.currentTime) }, e.duration ? e.currentTime / e.duration : 0);
    };
    const t = window.setInterval(() => !e.paused && keep(), 10_000);
    return () => {
      window.clearInterval(t);
      keep();
    };
  }, [doc.key, room]);
  const told = () => {
    const e = el.current;
    if (e) setNow({ at: e.currentTime, long: e.duration, on: !e.paused, speed: e.playbackRate, loud: e.volume, mute: e.muted, loop: e.loop });
  };
  const step = async (by: number, quiet = false) => {
    const n = await api.fileNext(doc.info.id, by, false).catch(() => null);
    if (n) replace(doc.key, n);
    else if (!quiet) say("There's no other in this folder");
  };
  const play = () => (v().paused ? v().play().catch(() => {}) : v().pause());
  const skip = (s: number) => (v().currentTime = Math.max(0, Math.min(v().duration || 0, v().currentTime + s)));
  useKeys((e, k) => {
    if (e.ctrlKey || e.metaKey) return false;
    if (k === " " || k === "k") return play(), true;
    if (k === "arrowright" || k === "l") return skip(k === "l" ? 10 : 5), true;
    if (k === "arrowleft" || k === "j") return skip(k === "j" ? -10 : -5), true;
    if (k === "arrowup" || k === "arrowdown") return (v().volume = Math.max(0, Math.min(1, v().volume + (k === "arrowup" ? 0.1 : -0.1)))), true;
    if (k === "m") return (v().muted = !v().muted), true;
    if (k === "f") return setFull(!full), true;
    if (k === "," || k === ".") return v().pause(), skip(k === "." ? 1 / 30 : -1 / 30), true;
    return /^[a-z0-9]$/.test(k);
  });
  return (
    <div className={`vroom film${sound ? " film--sound" : ""}`}>
      <video
        ref={el}
        src={room.url}
        autoPlay
        crossOrigin="anonymous"
        className="no-slide"
        onClick={play}
        onDoubleClick={() => setFull(!full)}
        onLoadedMetadata={() => (room.at > 3 && room.at < v().duration - 5 ? (v().currentTime = room.at) : 0, told())}
        onTimeUpdate={told}
        onPlay={told}
        onPause={told}
        onRateChange={told}
        onVolumeChange={told}
        onEnded={() => step(1, true)}
        onError={() => setBad(true)}
      />
      {sound && !bad ? (
        <div className={`film__disc${now.on ? " is-on" : ""}`}>
          <i />
          <b>{doc.info.name.replace(/\.[^.]*$/, "")}</b>
          <span>{doc.info.folder}</span>
        </div>
      ) : null}
      {bad ? (
        <div className="pane film__bad">
          <b>Windows can't play this one here</b>
          <span>It's written in a way (codec) that this PC's built-in player doesn't know. VLC or another player usually does.</span>
          <div>
            <button className="chip" onClick={() => api.fileOpenWith(doc.info.id, null).catch((e) => say(String(e)))}>
              Open in another app
            </button>
          </div>
        </div>
      ) : (
        <Dock busy={!now.on}>
          <Tool title="The one before" onClick={() => step(-1)}>
            <SkipBack size={14} />
          </Tool>
          <Tool title="10 seconds back (J)" onClick={() => skip(-10)}>
            <RotateCcw size={14} />
          </Tool>
          <Tool on title={now.on ? "Pause (Space)" : "Play (Space)"} onClick={play}>
            {now.on ? <Pause size={16} /> : <Play size={16} />}
          </Tool>
          <Tool title="10 seconds on (L)" onClick={() => skip(10)}>
            <RotateCw size={14} />
          </Tool>
          <Tool title="The next" onClick={() => step(1)}>
            <SkipForward size={14} />
          </Tool>
          <span className="vdock__time">
            {clock(now.at)}
            <input type="range" aria-label="Where it is" min={0} max={now.long || 1} step={0.1} value={now.at} style={{ "--p": `${(now.at / (now.long || 1)) * 100}%` } as React.CSSProperties} onChange={(e) => (v().currentTime = Number(e.target.value))} />
            {clock(now.long)}
          </span>
          <Tool on={now.mute} title="Sound (M, ↑ ↓)" onClick={() => (v().muted = !now.mute)}>
            {now.mute || !now.loud ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </Tool>
          <Pop title="Speed" on={now.speed !== 1} label={now.speed === 1 ? <Gauge size={14} /> : `${now.speed}×`}>
            {(close) =>
              [0.5, 0.75, 1, 1.25, 1.5, 2, 3].map((s) => (
                <Row key={s} on={s === now.speed} onClick={() => ((v().playbackRate = s), close())}>
                  {s === 1 ? "Normal" : `${s}×`}
                </Row>
              ))
            }
          </Pop>
          <Tool on={now.loop} title="Over and over" onClick={() => ((v().loop = !now.loop), told())}>
            <Repeat1 size={15} />
          </Tool>
          {sound ? null : (
            <>
              <Sep />
              <Tool
                title="This frame to the Artboard"
                onClick={async () => {
                  const c = document.createElement("canvas");
                  c.width = v().videoWidth;
                  c.height = v().videoHeight;
                  c.getContext("2d")!.drawImage(v(), 0, 0);
                  try {
                    await putPicture(c.toDataURL("image/jpeg", 0.9), c.width, c.height, true);
                    v().pause();
                    showModule("board");
                  } catch {
                    say("This film doesn't let its pictures be copied.");
                  }
                }}
              >
                <Brush size={15} />
              </Tool>
              <Tool title="In a small window of its own" onClick={() => v().requestPictureInPicture?.().catch(() => say("That doesn't work with this film."))}>
                <PictureInPicture2 size={15} />
              </Tool>
              <Tool on={full} title="Whole screen (F)" onClick={() => setFull(!full)}>
                <Maximize size={14} />
              </Tool>
            </>
          )}
        </Dock>
      )}
    </div>
  );
}
