// Electron screen API probe. Writes RESULT_JSON to the given path and always exits.
// Run from poc/poc-16: electron.exe escreen.cjs <out.json>
const { app, screen } = require("electron");
const fs = require("node:fs");
const { execFileSync } = require("node:child_process");
const path = require("node:path");

const outPath = process.argv[2] || path.join(__dirname, "escreen.out.json");
const geoExe = path.join(__dirname, "..", "poc-14", "geo.exe");
const geo = (args) => JSON.parse(execFileSync(geoExe, args, { encoding: "utf8" }));

function finish(obj) {
  fs.writeFileSync(outPath, JSON.stringify(obj, null, 1));
  app.exit(0);
}

setTimeout(() => finish({ ok: false, error: "timeout" }), 20000);

app.disableHardwareAcceleration();
app.whenReady().then(() => {
  try {
    const displays = screen.getAllDisplays().map((d) => ({ id: d.id, bounds: d.bounds, scaleFactor: d.scaleFactor }));
    const primary = screen.getPrimaryDisplay();
    const before = screen.getCursorScreenPoint();
    const info = geo(["info"]);
    const move = geo(["move", "960", "540"]);
    const after = screen.getCursorScreenPoint();
    const phys = geo(["logical"]);
    const restore = geo(["move", String(before.x), String(before.y)]);
    finish({
      ok: true,
      electron: process.versions.electron,
      node: process.versions.node,
      displayCount: displays.length,
      primaryScale: primary.scaleFactor,
      primaryBounds: primary.bounds,
      displays,
      geoMonitors: info.monitors,
      virtualDesktop: info.virtualScreen,
      cursorBefore: before,
      placement: {
        injected: [960, 540],
        geoInjected: move,
        electronPoint: after,
        geoPhysical: phys.physical,
        equal: after.x === phys.physical[0] && after.y === phys.physical[1],
        dx: after.x - phys.physical[0],
        dy: after.y - phys.physical[1],
        restored: restore,
      },
    });
  } catch (err) {
    finish({ ok: false, error: String(err && err.stack || err) });
  }
});
