# Budget

A personal budgeting app: monthly category budgets, with unspent money rolling into reserves for each category.
It's a home-screen web app hosted on GitHub Pages at https://jackpakela-pq.github.io/budget/.

The pages here are only the interface. All data lives in the `budget` schema of The House Menu's Supabase
project, behind sign-in, and its access rules only answer to members of each household.

- `index.html`, `styles.css`, `app.js`: the app (Home, History, Charts, Settings, setup, invites)
- `import.js`: reads card statements (PDF, CSV, OFX/QFX) in the browser; files are never uploaded
- `config.js`: Supabase project URL and publishable key (safe to publish)
- `sw.js`, `manifest.webmanifest`, `icons/`: home-screen install and offline shell
- `fonts/`: Inter (SIL Open Font License, see `fonts/INTER-LICENSE.txt`)
- `vendor/`: the Supabase client and pdf.js (Apache 2.0, see `vendor/pdfjs/LICENSE`)

When publishing a change, bump the `?v=` number on the files in `index.html` (and the cache name in `sw.js`),
so browsers load the new files together instead of mixing them with cached ones.
