// One-time sign-in for the Chrome Web Store API. Run: npm run store:auth
// Opens Google's consent page, receives the answer on a loopback address (PKCE, no secret leaves your machine except to Google)
// and saves the refresh token next to your OAuth client in ~/.riftatlas-stats/webstore.json. The token is never printed.
// Needs: an OAuth client of type "Desktop app" (see docs/store-api.md): CWS_CLIENT_ID and CWS_CLIENT_SECRET in the environment.
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const SCOPE = 'https://www.googleapis.com/auth/chromewebstore';
const file = process.env.CWS_CREDENTIALS || path.join(os.homedir(), '.riftatlas-stats', 'webstore.json');
const clientId = process.env.CWS_CLIENT_ID;
const clientSecret = process.env.CWS_CLIENT_SECRET;
if (!clientId || !clientSecret) {
  console.error('Set CWS_CLIENT_ID and CWS_CLIENT_SECRET (the Desktop-app OAuth client, see docs/store-api.md).');
  process.exit(1);
}

const b64 = (b) => b.toString('base64url');
const verifier = b64(crypto.randomBytes(48));
const challenge = b64(crypto.createHash('sha256').update(verifier).digest());
const state = b64(crypto.randomBytes(16));

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (url.pathname !== '/') { res.writeHead(404); return res.end(); }
  const done = (code, msg) => { res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8' }); res.end(msg); };
  if (url.searchParams.get('state') !== state) { done(400, 'State mismatch.'); return finish(1, 'State mismatch: the answer did not come from this sign-in.'); }
  if (url.searchParams.get('error')) { done(400, 'Declined.'); return finish(1, 'Google reported: ' + url.searchParams.get('error')); }
  try {
    const r = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code: url.searchParams.get('code'), client_id: clientId, client_secret: clientSecret, redirect_uri: redirect, grant_type: 'authorization_code', code_verifier: verifier }),
    });
    const body = await r.json();
    if (!body.refresh_token) throw new Error(body.error_description || body.error || 'no refresh token in the answer (revoke the app at myaccount.google.com/permissions and run again)');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify({ clientId, clientSecret, refreshToken: body.refresh_token }, null, 2), { mode: 0o600 });
    done(200, 'Signed in. You can close this tab and go back to the terminal.');
    finish(0, 'Saved to ' + file);
  } catch (e) { done(500, 'Failed.'); finish(1, String(e.message || e)); }
});

let redirect = '';
function finish(code, msg) { console.log(msg); server.close(); setTimeout(() => process.exit(code), 100); }

server.listen(0, '127.0.0.1', () => {
  redirect = `http://127.0.0.1:${server.address().port}`;
  const auth = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: clientId, redirect_uri: redirect, response_type: 'code', scope: SCOPE, access_type: 'offline', prompt: 'consent',
    code_challenge: challenge, code_challenge_method: 'S256', state,
  });
  console.log('Open this address in the browser where you are signed in as the store publisher:\n\n' + auth + '\n');
  try { // convenience only; the address above works by hand
    if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', auth.replace(/&/g, '^&')], { stdio: 'ignore', detached: true }).unref();
    else spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [auth], { stdio: 'ignore', detached: true }).unref();
  } catch (_) { /* printed above */ }
});
