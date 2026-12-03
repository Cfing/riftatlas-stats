# Releasing

1. Update `CHANGELOG.md` (new version section) and the version in `manifest.json`, `package.json` and the placeholder in `.github/ISSUE_TEMPLATE/bug_report.yml`.
2. `npm test` must pass.
3. `npm run pack` writes `dist/riftatlas-stats-<version>.zip` and `dist/riftatlas-stats.zip` (runtime files only).
4. Commit, tag `v<version>`, push both.
5. `gh release create v<version> dist/riftatlas-stats.zip dist/riftatlas-stats-<version>.zip --notes-file <the changelog section>`.
   The README's download link (`releases/latest/download/riftatlas-stats.zip`) then serves the new build.
6. Chrome Web Store: `npm run store:publish` (one-time setup in [store-api.md](store-api.md)), or upload `dist/riftatlas-stats-<version>.zip`; the listing text, permission justifications and privacy answers are in `store/listing.md`.
7. Check the CI run on the pushed commit.

Manual check before a release (the site is unofficial territory, so protocol changes show up here first): load the unpacked build,
play one game against someone, and confirm the game appears with its play order, that the overview shows it, and that nothing in the
extension's console reports a capture problem.
