// Stands in for an AI desktop app in the automatic Windows checks: a chat with
// an "Allow?" card, drawn by Electron like the real ones. Every answer is
// written to the file in FAKE_OUT. FAKE_SONG: also plays that sound file.
const { app, BrowserWindow, ipcMain } = require("electron");
const fs = require("fs");

app.commandLine.appendSwitch("autoplay-policy", "no-user-gesture-required");
app.whenReady().then(() => {
  const w = new BrowserWindow({ width: 760, height: 560, x: 20, y: 180, title: "Claude", webPreferences: { nodeIntegration: true, contextIsolation: false } });
  w.removeMenu();
  w.loadFile("index.html", { query: { song: process.env.FAKE_SONG || "" } });
  ipcMain.on("answer", (_, what) => fs.appendFileSync(process.env.FAKE_OUT, what + "\n"));
  // Which moment to show next is written into a file by the check.
  let last = "";
  setInterval(() => {
    let now = "";
    try {
      now = fs.readFileSync(process.env.FAKE_IN, "utf8").trim();
    } catch {}
    if (now === last) return;
    last = now;
    if (now.startsWith("minimize")) w.minimize();
    w.webContents.send("show", now.replace("minimize ", ""));
  }, 200);
});
