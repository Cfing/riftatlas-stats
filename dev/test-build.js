// Builds an unpacked copy of the extension to try before shipping: dist/test-build (load it with chrome://extensions -> Load unpacked).
// It is the working tree as it is now, named "RiftAtlas Stats+ (test)" so it cannot be mistaken for the store build. It has its own
// extension id, hence its own storage: nothing it records mixes with the store version's data. Turn the store version off while
// testing (both would run on the same page). Run: npm run test-build
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');
const out = path.join(root, 'dist', 'test-build');
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

for (const item of ['src', 'icons', 'LICENSE', 'PRIVACY.md']) fs.cpSync(path.join(root, item), path.join(out, item), { recursive: true });
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
manifest.name += ' (test)';
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log(`${out}\n${manifest.name} ${manifest.version}`);
