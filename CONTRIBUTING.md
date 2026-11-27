# Contributing

- `npm test` runs everything (no dependencies, Node 18+). `npm run dev` serves a preview with synthetic data.
- Statistics are defined in [docs/statistics.md](docs/statistics.md); change the definition first, then the code.
- Protocol facts the extension relies on are in [docs/protocol-notes.md](docs/protocol-notes.md). The site is unofficial
  territory: if it changes a message, update the notes and add a test with the new shape.
- No polling timers and no guessing from page text: read events and the site's own data.
- Keep everything local: the extension must never send data anywhere.
