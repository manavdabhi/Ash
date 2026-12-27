// Websites in the Apps section: Ash's looks, and links that would open a new
// browser window open as a tab in Ash instead.

if (ASH.mode === "site" && top_) {
  if (ASH.dark) {
    styles(
      document,
      `:root { accent-color: #8b5cf6; caret-color: #a78bfa; scrollbar-width: thin; scrollbar-color: rgba(139,92,246,.45) transparent }
       ::selection { background: rgba(139,92,246,.5); color: #fff }
       :where(html) { background: #0a0a0f }
       :where(body, h1, h2, h3, h4, h5, p, li, a, button, input, textarea, select, td, th, label) { font-family: "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif }
       :where(:focus-visible) { outline: 2px solid #8b5cf6; outline-offset: 2px }
       body > footer, body > div > footer, body > div > div > footer, #footer, [role="contentinfo"] { display: none !important }`,
    );
    // The card's own light along the edges, over whatever the page is.
    whenReady(() => {
      const edge = document.createElement("ash-edge");
      edge.style.cssText = "all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647;box-shadow:inset 0 0 0 1px rgba(139,92,246,.22),inset 0 18px 40px -30px rgba(139,92,246,.55)";
      document.documentElement.append(edge);
    });
  }

  // What the site says about itself, for its tile: some don't answer anyone but a browser.
  whenReady(() => {
    const head = [...document.querySelectorAll("head > title, head > meta[content], head > link[rel*='icon']")].map((e) => (e.localName === "title" ? `<title>${document.title}</title>` : e.outerHTML)).filter((t) => t.length < 1000);
    tell("head", { head: head.join("\n").slice(0, 60000) });
  });

  document.addEventListener(
    "click",
    (e) => {
      if (!e.isTrusted || e.defaultPrevented || e.button !== 0) return;
      const a = e.composedPath().find((n) => n.tagName === "A" && n.href);
      if (!a || !/^https?:/.test(a.href) || a.hasAttribute("download")) return;
      const base = document.querySelector("base[target]")?.target ?? "";
      const own = !["_blank", "blank", "_new", "new"].includes((a.target || base).toLowerCase());
      if (own && !e.ctrlKey && !e.metaKey && !e.shiftKey) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      tell("open", { url: a.href });
    },
    // After the page had its say: an app may handle its links itself.
    false,
  );
  // A browser's menu on an empty spot gives the game away. On text, links,
  // pictures and boxes to type in it's useful.
  document.addEventListener("contextmenu", (e) => {
    const n = e.composedPath()[0];
    const useful = n.closest?.("a, img, video, audio, input, textarea, [contenteditable]") || String(getSelection() ?? "").trim();
    if (!useful && !e.defaultPrevented) e.preventDefault();
  });
}
