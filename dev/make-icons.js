// Generates icons/icon-{16,32,48,128}.png (the site's dark navy with a gold diamond and a + cut out of it) with no dependencies.
// Run: node dev/make-icons.js
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const BG = [7, 16, 28, 255]; // site background #07101c
const GOLD = [255, 231, 183, 255]; // site accent #ffe7b7
const EDGE = [159, 223, 242, 255]; // cyan #9fdff2

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** Supersampled so the diamond edge is smooth at every size. */
function render(size) {
  const SS = 4, rows = [];
  const c = (size - 1) / 2, r = size * 0.4, rim = Math.max(1, size * 0.045), len = size * 0.17, arm = Math.max(0.9, size * 0.05);
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 4); // filter byte 0
    for (let x = 0; x < size; x++) {
      let acc = [0, 0, 0, 0];
      for (let sy = 0; sy < SS; sy++) for (let sx = 0; sx < SS; sx++) {
        const d = Math.abs(x + (sx + 0.5) / SS - 0.5 - c) + Math.abs(y + (sy + 0.5) / SS - 0.5 - c); // L1 distance: a diamond
        const dx = Math.abs(x + (sx + 0.5) / SS - 0.5 - c), dy = Math.abs(y + (sy + 0.5) / SS - 0.5 - c);
        const plus = (dx <= arm && dy <= len) || (dy <= arm && dx <= len); // the + of Stats+, cut out of the diamond
        const px = d <= r - rim ? (plus ? BG : GOLD) : d <= r ? EDGE : BG;
        for (let i = 0; i < 4; i++) acc[i] += px[i];
      }
      for (let i = 0; i < 4; i++) row[1 + x * 4 + i] = Math.round(acc[i] / (SS * SS));
    }
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}

const out = path.join(__dirname, '..', 'icons');
fs.mkdirSync(out, { recursive: true });
for (const s of [16, 32, 48, 128]) fs.writeFileSync(path.join(out, `icon-${s}.png`), render(s));
console.log('icons written to', out);
