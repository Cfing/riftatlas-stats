# Publishing to the Chrome Web Store from the command line

After this one-time setup, `npm run store:publish` uploads the packaged version and submits it for review. Google still reviews
every update before it goes live.

## One-time setup (about 15 minutes, all in the publisher's Google account)

1. **Google Cloud project.** Open https://console.cloud.google.com/projectcreate and create a project (any name, no billing needed).
2. **Enable the API.** In that project: *APIs & Services -> Library*, search **Chrome Web Store API**, press **Enable**.
3. **Consent screen.** *Google Auth Platform* (or *APIs & Services -> OAuth consent screen*): user type **External**, scope `.../auth/chromewebstore`.
   The *Branding* page asks for these (Google will not switch the app to production without them):
   - App name: `RiftAtlas Stats+ publisher`
   - User support email and developer contact email: the publisher's own Google account email
   - Application home page: `https://github.com/Cfing/riftatlas-stats`
   - Privacy policy: `https://github.com/Cfing/riftatlas-stats/blob/main/PRIVACY.md`
   - Authorized domain, if it asks for one: `github.com`
   Then set the publishing status to **In production**. (While it is in "Testing", Google expires the
   refresh token after 7 days and the sign-in would have to be repeated weekly. In production a personal tool just shows an "unverified
   app" warning once.)
4. **OAuth client.** *Credentials -> Create credentials -> OAuth client ID*, type **Desktop app**. Copy the client id and the client secret.
5. **Sign in once.** In PowerShell, in this folder:
   ```
   $env:CWS_CLIENT_ID = "<client id>"
   $env:CWS_CLIENT_SECRET = "<client secret>"
   npm run store:auth
   ```
   Approve the access in the browser, signed in as the account that owns the store listing. The refresh token is saved in
   `%USERPROFILE%\.riftatlas-stats\webstore.json` (outside the repository, never printed).
6. **Extension id.** It is the 32-letter id in the extension's store address (`chromewebstore.google.com/detail/<name>/<id>`). Add
   `"extensionId": "<id>"` to the saved file, or set `CWS_EXTENSION_ID`.

## Every release
```
npm test
npm run pack
npm run store:publish -- --dry-run   # checks the login, the store's current version and the package; sends nothing
npm run store:publish                # uploads and submits for review
```
`--upload-only` uploads the draft without submitting it.

## What it does not do
The store listing (description, screenshots, privacy answers) is edited in the dashboard; the API only sends packages. The
login file holds a long-lived token: keep it private, and revoke it at https://myaccount.google.com/permissions if it leaks.
