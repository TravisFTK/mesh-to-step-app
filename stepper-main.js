// Mesh to STEP Bench: a window around the web app, with a self-update from GitHub.
const { app, BrowserWindow, protocol, net, dialog, shell, Menu } = require("electron");
const path = require("path");
const fs = require("fs");
const { pathToFileURL } = require("url");
const cfg = require("./update.json");

protocol.registerSchemesAsPrivileged([
  { scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, corsEnabled: true } },
]);

const bundled = (n) => path.join(__dirname, "web", n);
const dataDir = () => path.join(app.getPath("userData"), "webapp");
// the downloaded copy wins over the one packed into the app, but only if it is newer
function readNum(f) { try { return parseInt(fs.readFileSync(f, "utf8").trim(), 10) || 0; } catch (e) { return 0; } }
function currentFile(name) {
  const dl = path.join(dataDir(), name);
  const useDl = fs.existsSync(dl) && readNum(path.join(dataDir(), "version.txt")) > readNum(bundled("version.txt"));
  return useDl ? dl : bundled(name);
}
const currentVersion = () => Math.max(readNum(bundled("version.txt")), readNum(path.join(dataDir(), "version.txt")));

async function checkForUpdate(win, manual) {
  if (!cfg.owner || cfg.owner.startsWith("YOUR-")) { if (manual) dialog.showMessageBox(win, { type: "info", message: "Updates are not set up", detail: "Put your GitHub name in update.json." }); return; }
  const base = `https://raw.githubusercontent.com/${cfg.owner}/${cfg.repo}/${cfg.branch}/`;
  const bust = "?t=" + Date.now(); // a new address each time, so GitHub's 5-minute file cache is skipped
  try {
    const vr = await net.fetch(base + "version.txt" + bust, { cache: "no-store" });
    if (!vr.ok) throw new Error("HTTP " + vr.status);
    const remote = parseInt((await vr.text()).trim(), 10);
    if (!remote || remote <= currentVersion()) { if (manual) dialog.showMessageBox(win, { type: "info", message: "Stepper is up to date", detail: `You have v${currentVersion()}.` }); return; }
    const hr = await net.fetch(base + "index.html" + bust, { cache: "no-store" });
    if (!hr.ok) throw new Error("HTTP " + hr.status);
    const html = await hr.text();
    if (html.length < 100000 || !/<script/i.test(html)) throw new Error("the downloaded page looked wrong");
    fs.mkdirSync(dataDir(), { recursive: true });
    fs.writeFileSync(path.join(dataDir(), "index.html.tmp"), html);
    fs.renameSync(path.join(dataDir(), "index.html.tmp"), path.join(dataDir(), "index.html"));
    fs.writeFileSync(path.join(dataDir(), "version.txt"), String(remote));
    const r = await dialog.showMessageBox(win, { type: "info", buttons: ["Reload now", "Later"], defaultId: 0, message: `Updated to v${remote}`, detail: "Reload to use the new version. Anything you have open will be reset." });
    if (r.response === 0) win.reload();
  } catch (e) { if (manual) dialog.showMessageBox(win, { type: "warning", message: "Could not check for updates", detail: String(e && e.message || e) }); /* otherwise offline: keep going */ }
}

function buildMenu() {
  const win = () => BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0];
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: "Stepper", submenu: [
      { label: "Check for Updates…", accelerator: "CmdOrCtrl+U", click: () => checkForUpdate(win(), true) },
      { type: "separator" }, { role: "hide" }, { role: "hideOthers" }, { role: "unhide" }, { type: "separator" }, { role: "quit" } ] },
    { label: "Edit", submenu: [{ role: "undo" }, { role: "redo" }, { type: "separator" }, { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }] },
    { label: "View", submenu: [{ role: "reload" }, { role: "toggleDevTools" }, { type: "separator" }, { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }, { type: "separator" }, { role: "togglefullscreen" }] },
    { label: "Window", submenu: [{ role: "minimize" }, { role: "zoom" }, { role: "close" }] },
  ]));
}

function makeWindow() {
  const win = new BrowserWindow({ width: 1500, height: 960, title: "Mesh to STEP Bench", backgroundColor: "#1b1d21", webPreferences: { contextIsolation: true, sandbox: true } });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: "deny" }; });
  win.loadURL("app://local/index.html");
  win.webContents.once("did-finish-load", () => setTimeout(() => checkForUpdate(win), 3000));
  return win;
}

app.whenReady().then(() => {
  protocol.handle("app", (req) => {
    const name = path.basename(new URL(req.url).pathname) || "index.html";
    if (!["index.html", "oc.txt", "version.txt"].includes(name)) return new Response("not found", { status: 404 });
    if (name === "index.html") {
      // the page is a fragment (as the artifact host expects), so give it a proper document around it, in UTF-8
      const body = fs.readFileSync(currentFile(name), "utf8");
      const doc = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"></head><body>' + body + "</body></html>";
      return new Response(doc, { headers: { "Content-Type": "text/html; charset=utf-8" } });
    }
    return net.fetch(pathToFileURL(currentFile(name)).toString());
  });
  buildMenu();
  makeWindow();
  app.on("activate", () => { if (!BrowserWindow.getAllWindows().length) makeWindow(); });
});
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });
