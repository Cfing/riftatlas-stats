// Renders the store screenshots (1280x800) from the dev preview with synthetic data, using the locally installed Chrome.
// Run: node dev/screenshots.js   -> store/screenshots/*.png
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const out = path.join(root, 'store', 'screenshots');
const PORT = 8766;
const CHROME = [process.env.CHROME_PATH, 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
  .find((p) => p && fs.existsSync(p));
if (!CHROME) { console.error('Chrome not found: set CHROME_PATH'); process.exit(1); }

fs.mkdirSync(out, { recursive: true });
const server = spawn(process.execPath, [path.join(__dirname, 'serve.js'), String(PORT)], { stdio: 'ignore' });
const SHOTS = [['1-overview', 'overview'], ['2-against-an-opponent', 'versus'], ['3-cards', 'cards'], ['4-matchups', 'matchups'], ['5-panel', 'panel']];
setTimeout(() => {
  try {
    for (const [file, shot] of SHOTS) {
      const target = path.join(out, file + '.png');
      const r = spawnSync(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', '--force-device-scale-factor=1', '--window-size=1280,800',
        '--virtual-time-budget=6000', `--screenshot=${target}`, `http://localhost:${PORT}/dev/preview.html?shot=${shot}`], { stdio: 'ignore' });
      const b = fs.existsSync(target) ? fs.readFileSync(target) : null;
      console.log(file, b ? `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}` : 'FAILED', r.status);
    }
  } finally { server.kill(); }
}, 800);
