// Uploads dist/riftatlas-stats-<version>.zip to the Chrome Web Store and submits it for review.
//   npm run store:publish              upload + publish the version in manifest.json
//   npm run store:publish -- --dry-run checks everything, sends nothing
//   npm run store:publish -- --upload-only   uploads the draft without submitting it
// Credentials: ~/.riftatlas-stats/webstore.json (written by `npm run store:auth`) or CWS_CLIENT_ID, CWS_CLIENT_SECRET, CWS_REFRESH_TOKEN.
// The extension id: CWS_EXTENSION_ID, or "extensionId" in that file. Nothing here is ever printed except statuses.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const root = path.join(__dirname, '..');
const args = new Set(process.argv.slice(2));
const dry = args.has('--dry-run');
const uploadOnly = args.has('--upload-only');
const API = 'https://www.googleapis.com';

const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));
const zipPath = path.join(root, 'dist', `riftatlas-stats-${manifest.version}.zip`);

function credentials() {
  const file = process.env.CWS_CREDENTIALS || path.join(os.homedir(), '.riftatlas-stats', 'webstore.json');
  let saved = {};
  try { saved = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { /* environment only */ }
  const c = {
    clientId: process.env.CWS_CLIENT_ID || saved.clientId,
    clientSecret: process.env.CWS_CLIENT_SECRET || saved.clientSecret,
    refreshToken: process.env.CWS_REFRESH_TOKEN || saved.refreshToken,
    extensionId: process.env.CWS_EXTENSION_ID || saved.extensionId,
  };
  const missing = Object.entries(c).filter(([, v]) => !v).map(([k]) => k);
  if (missing.length) throw new Error('Missing: ' + missing.join(', ') + '. See docs/store-api.md.');
  return c;
}

async function accessToken(c) {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: c.clientId, client_secret: c.clientSecret, refresh_token: c.refreshToken, grant_type: 'refresh_token' }),
  });
  const b = await r.json();
  if (!b.access_token) throw new Error('Google refused the login: ' + (b.error_description || b.error) + '. Run `npm run store:auth` again.');
  return b.access_token;
}

const ver = (v) => String(v).split('.').map(Number);
const newer = (a, b) => { const x = ver(a), y = ver(b); for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] || 0) - (y[i] || 0); if (d) return d > 0; } return false; };

async function main() {
  if (!fs.existsSync(zipPath)) throw new Error(`${path.relative(root, zipPath)} not found. Run: npm run pack`);
  const zip = fs.readFileSync(zipPath);
  console.log(`Package: ${path.relative(root, zipPath)} (${zip.length} bytes), version ${manifest.version}`);
  const c = credentials();
  const token = await accessToken(c);
  const headers = { authorization: 'Bearer ' + token, 'x-goog-api-version': '2' };

  // The store refuses a version that is not newer than the one it has; say so before uploading.
  const cur = await (await fetch(`${API}/chromewebstore/v1.1/items/${c.extensionId}?projection=DRAFT`, { headers })).json();
  if (cur.error) throw new Error('The store answered: ' + (cur.error.message || JSON.stringify(cur.error)));
  console.log(`Store: ${cur.crxVersion ? 'draft/current version ' + cur.crxVersion : 'no version reported'}, status ${(cur.itemError || []).length ? 'with errors' : 'ok'}`);
  if (cur.crxVersion && !newer(manifest.version, cur.crxVersion)) throw new Error(`Version ${manifest.version} is not newer than ${cur.crxVersion} in the store. Bump the version first.`);
  if (dry) { console.log('Dry run: everything checks out, nothing was sent.'); return; }

  const up = await (await fetch(`${API}/upload/chromewebstore/v1.1/items/${c.extensionId}`, { method: 'PUT', headers, body: zip })).json();
  console.log('Upload:', up.uploadState, (up.itemError || []).map((e) => e.error_detail || e.error_code).join('; '));
  if (up.uploadState !== 'SUCCESS') throw new Error('The store did not accept the package.');
  if (uploadOnly) { console.log('Uploaded as a draft. Submit it from the dashboard when ready.'); return; }

  const pub = await (await fetch(`${API}/chromewebstore/v1.1/items/${c.extensionId}/publish`, { method: 'POST', headers })).json();
  console.log('Publish:', (pub.status || []).join(', '), (pub.statusDetail || []).join('; '));
  if (!(pub.status || []).some((s) => s === 'OK' || s === 'ITEM_PENDING_REVIEW')) throw new Error('The store did not accept the submission.');
  console.log('Submitted for review. Google reviews it before it goes live.');
}

main().catch((e) => { console.error(e.message || e); process.exit(1); });
