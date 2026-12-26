// The pages Ash can open inside itself (same keys as `chats.rs` in ash-core).

export const CHATS: Record<string, { name: string; accent: string }> = {
  discord: { name: "Discord", accent: "#5865F2" },
  whatsapp: { name: "WhatsApp", accent: "#25D366" },
  instagram: { name: "Instagram", accent: "#C13584" },
  telegram: { name: "Telegram", accent: "#2AABEE" },
  messenger: { name: "Messenger", accent: "#0084FF" },
  facebook: { name: "Facebook", accent: "#1877F2" },
  snapchat: { name: "Snapchat", accent: "#FFFC00" },
  x: { name: "X", accent: "#71767B" },
  linkedin: { name: "LinkedIn", accent: "#0A66C2" },
  slack: { name: "Slack", accent: "#611F69" },
  teams: { name: "Teams", accent: "#7B83EB" },
  youtube: { name: "YouTube", accent: "#8b5cf6" },
  ytmusic: { name: "YouTube Music", accent: "#8b5cf6" },
  spotify: { name: "Spotify", accent: "#1DB954" },
  video: { name: "Videos", accent: "#8b5cf6" },
};

/** Pages that belong to Music or Video, not to the chats. */
export const MUSIC_PAGES = ["youtube", "ytmusic", "spotify"] as const;
export const isChat = (site: string) => site !== "video" && !(MUSIC_PAGES as readonly string[]).includes(site);
