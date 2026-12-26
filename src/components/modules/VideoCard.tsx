// Several videos at once: YouTube, Twitch, Vimeo, links to video files and
// files of this PC. The wall itself is a page of Ash's own (src/video), laid
// over the pane like the others; click a video there to switch to it.

import { FolderOpen, LayoutGrid, PanelLeft, Plus } from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/backend";
import { useData } from "@/store/data";
import { CardTools } from "../ui/CardTools";
import { PagePane } from "../ui/PagePane";

export function VideoCard() {
  const { videos, layout } = useData((s) => s.library);
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const add = async (what: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await what();
      setLink("");
    } catch (e) {
      setError(String(e));
    }
    setBusy(false);
  };
  const addLink = (text: string) => text.trim() && add(() => api.videoAdd(text.trim()));

  return (
    <div className="chat">
      <header>
        <form
          className="linkbox"
          onSubmit={(e) => {
            e.preventDefault();
            addLink(link);
          }}
        >
          <Plus size={13} />
          <input
            value={link}
            autoFocus
            spellCheck={false}
            placeholder="Paste a YouTube, Twitch or Vimeo link"
            onChange={(e) => {
              setLink(e.target.value);
              setError(null);
            }}
            onPaste={(e) => {
              const text = e.clipboardData.getData("text").trim();
              if (link || !/^(https?:\/\/)?[\w.-]+\.\w+\/\S+$/.test(text)) return;
              e.preventDefault();
              addLink(text);
            }}
          />
          {busy ? <i className="dots" /> : null}
        </form>
        <button className="chip" onClick={() => add(api.videoFiles)}>
          <FolderOpen size={12} /> From this PC
        </button>
        <span className={`linkbox__say${error ? " is-err" : ""}`}>{error ?? (videos.length > 1 ? `${videos.length} videos. Click one to switch to it.` : "")}</span>
        <button className={`icon-btn${layout === "stage" ? " is-on" : ""}`} title="One large, the others beside it" aria-pressed={layout === "stage"} onClick={() => api.videoLayout("stage")}>
          <PanelLeft size={14} />
        </button>
        <button className={`icon-btn${layout === "grid" ? " is-on" : ""}`} title="All the same size" aria-pressed={layout === "grid"} onClick={() => api.videoLayout("grid")}>
          <LayoutGrid size={14} />
        </button>
        <CardTools />
      </header>
      {videos.length ? (
        <PagePane site="video" hint="Your videos are on their way." zoom={[1, 1]} focus={false} outside={false} />
      ) : (
        <div className="pane">
          <b>Watch several videos at once</b>
          <span>Copy a link from YouTube, Twitch or Vimeo and press Ctrl+V here, then add more. Or pick films from this PC. Up to nine play side by side; click one to switch to it and hear it.</span>
        </div>
      )}
    </div>
  );
}
