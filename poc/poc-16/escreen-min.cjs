const { app } = require("electron");
console.log("BOOT " + process.versions.electron + " asar=" + app.isPackaged);
app.whenReady().then(() => { console.log("READY"); app.quit(); });
setTimeout(() => { console.log("TIMEOUT"); process.exit(3); }, 15000);
