# Budget

A personal budgeting app: monthly category budgets, with unspent money rolling into reserves for each category.
It's a home-screen web app hosted on GitHub Pages at https://jackpakela-pq.github.io/budget/.

The pages here are only the interface. All data lives in the `budget` schema of The House Menu's Supabase
project, behind sign-in, and its access rules only answer to members of each household.

- `index.html`, `styles.css`, `app.js`: the app
- `config.js`: Supabase project URL and publishable key (safe to publish)
- `vendor/supabase.js`: the Supabase client library
