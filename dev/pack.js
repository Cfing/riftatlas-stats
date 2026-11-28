// Builds dist/riftatlas-stats-<version>.zip (the folder to upload to the Chrome Web Store) and a copy named
// dist/riftatlas-stats.zip (the stable download link of the GitHub release), no dependencies.
// Only runtime files go in: manifest, src, icons, licence, privacy note.
// Run: node dev/pack.js
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const root = path.join(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const INCLUDE = ['manifest.json', 'src', 'icons', 'LICENSE', 'PRIVACY.md', 'README.md'];

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

function* walk(rel) {
  const abs = path.join(root, rel);
  if (fs.statSync(abs).isDirectory()) for (const name of fs.readdirSync(abs).sort()) yield* walk(path.posix.join(rel.split(path.sep).join('/'), name));
  else yield rel.split(path.sep).join('/');
}

const entries = [];
let offset = 0;
const parts = [];
for (const item of INCLUDE) {
  for (const rel of walk(item)) {
    const data = fs.readFileSync(path.join(root, rel));
    const deflated = zlib.deflateRawSync(data, { level: 9 });
    const name = Buffer.from(rel);
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x0800, 6); h.writeUInt16LE(8, 8);
    h.writeUInt16LE(0, 10); h.writeUInt16LE(0x21, 12); // fixed timestamp: builds are reproducible
    h.writeUInt32LE(crc32(data), 14); h.writeUInt32LE(deflated.length, 18); h.writeUInt32LE(data.length, 22);
    h.writeUInt16LE(name.length, 26);
    parts.push(h, name, deflated);
    entries.push({ name, crc: crc32(data), csize: deflated.length, size: data.length, offset });
    offset += h.length + name.length + deflated.length;
  }
}
const central = entries.map((e) => {
  const c = Buffer.alloc(46);
  c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x0800, 8); c.writeUInt16LE(8, 10);
  c.writeUInt16LE(0, 12); c.writeUInt16LE(0x21, 14); c.writeUInt32LE(e.crc, 16); c.writeUInt32LE(e.csize, 20); c.writeUInt32LE(e.size, 24);
  c.writeUInt16LE(e.name.length, 28); c.writeUInt32LE(e.offset, 42);
  return Buffer.concat([c, e.name]);
});
const cd = Buffer.concat(central);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);

const dist = path.join(root, 'dist');
fs.mkdirSync(dist, { recursive: true });
const file = path.join(dist, `riftatlas-stats-${manifest.version}.zip`);
const zip = Buffer.concat([...parts, cd, end]);
fs.writeFileSync(file, zip);
// the same package under a fixed name, so the README can link to .../releases/latest/download/riftatlas-stats.zip
fs.writeFileSync(path.join(dist, 'riftatlas-stats.zip'), zip);
console.log(`${file}\n${entries.length} files, ${fs.statSync(file).size} bytes`);
