const { app, BrowserWindow } = require("electron");
const { mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const path = require("node:path");

app.whenReady().then(async () => {
  const svg = readFileSync(path.join(__dirname, "../public/solara-mark.svg"), "utf8");
  const window = new BrowserWindow({ show: false, width: 256, height: 256, webPreferences: { nodeIntegration: false, contextIsolation: true, sandbox: true } });
  await window.loadURL("data:text/html,<html></html>");
  const data = await window.webContents.executeJavaScript(`(async () => {
    const image = new Image(); image.src = ${JSON.stringify("data:image/svg+xml;base64," + Buffer.from(svg).toString("base64"))};
    await image.decode(); const canvas = document.createElement('canvas'); canvas.width = 256; canvas.height = 256;
    canvas.getContext('2d').drawImage(image, 0, 0, 256, 256); return canvas.toDataURL('image/png');
  })()`);
  const png = Buffer.from(data.split(",")[1], "base64");
  const header = Buffer.alloc(22);
  header.writeUInt16LE(1, 2); header.writeUInt16LE(1, 4);
  header.writeUInt16LE(1, 10); header.writeUInt16LE(32, 12);
  header.writeUInt32LE(png.length, 14); header.writeUInt32LE(22, 18);
  const assets = path.join(__dirname, "assets"); mkdirSync(assets, { recursive: true });
  writeFileSync(path.join(assets, "solara.png"), png);
  writeFileSync(path.join(assets, "solara.ico"), Buffer.concat([header, png]));
  window.destroy(); app.quit();
}).catch(error => { console.error(error); app.exit(1); });
