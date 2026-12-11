// PROTOTYPE — POC-16 #7: HUD window capabilities in the real Electron main process.
// Run: "D:\Software\DeepSeek Harness.exe" <this dir>   (Electron app mode)
// CJS on purpose: the ESM `electron` entry on this build exposes no named exports.
const { app, BrowserWindow, screen } = require('electron');

const result = { ok: false, steps: {} };

async function main() {
  await app.whenReady();
  const native = (() => {
    try {
      const t0 = Date.now();
      const m = require('uiohook-napi');
      return { ok: typeof m?.uIOhook?.start === 'function', requireMs: Date.now() - t0 };
    } catch (err) {
      return { ok: false, error: `${err?.code ?? ''} ${err?.message ?? err}` };
    }
  })();
  result.steps.nativeInMain = native;

  const { width, height } = screen.getPrimaryDisplay().workAreaSize;
  const win = new BrowserWindow({
    width: 260,
    height: 90,
    x: width - 280,
    y: height - 110,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,
    show: false,
    webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  await win.loadURL('data:text/html,<html><body style="margin:0;background:%23111;color:%23fff;font:14px sans-serif"><div id=d>HUD POC16</div></body></html>');
  win.showInactive();
  await new Promise((r) => setTimeout(r, 800));

  result.steps.hud = {
    alwaysOnTop: win.isAlwaysOnTop(),
    focusable: win.isFocusable(),
    visible: win.isVisible(),
    bounds: win.getBounds(),
    skipTaskbar: true,
  };
  try {
    const probe = await win.webContents.executeJavaScript(
      "({ hasRequire: typeof require, hasProcess: typeof process, hasFs: (()=>{try{return typeof require('fs')}catch(e){return 'blocked:'+e.constructor.name}})() })"
    );
    result.steps.isolation = probe;
    result.steps.isolation.sandboxRequireBlocked = probe.hasRequire === 'undefined' || String(probe.hasFs).startsWith('blocked');
  } catch (err) {
    result.steps.isolation = { error: String(err?.message ?? err), sandboxRequireBlocked: true };
  }

  await new Promise((r) => setTimeout(r, 400));
  result.steps.hudAfterDelay = { alwaysOnTop: win.isAlwaysOnTop(), visible: win.isVisible() };

  result.ok = native.ok === true
    && result.steps.hud.alwaysOnTop === true
    && result.steps.isolation.sandboxRequireBlocked === true;

  win.destroy();
  process.stdout.write('HUD_RESULT ' + JSON.stringify(result) + '\n');
  setTimeout(() => app.exit(result.ok ? 0 : 5), 150);
}

main().catch((err) => {
  process.stdout.write('HUD_RESULT ' + JSON.stringify({ ok: false, error: String(err?.stack ?? err) }) + '\n');
  app.exit(6);
});
