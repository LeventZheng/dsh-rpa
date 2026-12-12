// Electron screen API probe: displays, cursor point, and a controlled cursor placement vs geo.exe.
// Run: poc\poc-16\node_modules\electron\dist\electron.exe poc\poc-14\escreen.cjs
const { app, screen } = require("electron");
const { execFileSync } = require("node:child_process");
const path = require("node:path");

function geo(args) {
  const exe = path.join(__dirname, "geo.exe");
  return JSON.parse(execFileSync(exe, args, { encoding: "utf8" }));
}

app.disableHardwareAcceleration();
app.whenReady().then(() => {
  const displays = screen.getAllDisplays().map((d) => ({
    id: d.id,
    bounds: d.bounds,
    scaleFactor: d.scaleFactor,
  }));
  const primary = screen.getPrimaryDisplay();
  const before = screen.getCursorScreenPoint();
  const info = geo(["info"]);

  // controlled placement: put the physical cursor at the primary display centre
  const move = geo(["move", "960", "540"]);
  const after = screen.getCursorScreenPoint();
  const afterPhysical = geo(["logical"]).physical;
  const back = geo(["move", String(before.x), String(before.y)]);

  const result = {
    runtime: "electron",
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    displayCount: displays.length,
    primaryBounds: primary.bounds,
    primaryScaleFactor: primary.scaleFactor,
    displays,
    geoMonitors: info.monitors,
    geoVirtualDesktop: [info.virtualLeft, info.virtualTop, info.virtualW, info.virtualH],
    cursorBefore: before,
    placement: {
      requestedPhysical: [960, 540],
      geoInjected: move,
      electronPoint: after,
      geoPhysicalReadback: afterPhysical,
      equal: after.x === afterPhysical.x && after.y === afterPhysical.y,
      dx: after.x - afterPhysical.x,
      dy: after.y - afterPhysical.y,
      restored: back,
    },
  };
  console.log("RESULT " + JSON.stringify(result));
  app.quit();
});
