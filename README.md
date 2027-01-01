# Maasrot

Track the maaser you owe, what you have planned, and what you have given.

- `src/` — the app (React + TypeScript, installable PWA, served from GitHub Pages)
- `api/` — the API (Node + Hono, SQLite on a Fly volume)

## Amounts

Everything is stored in agorot (integer minor units). An income record fixes its own maaser rate when it is created, so changing the rate in Settings never rewrites history.

- **Maaser due** = maaser on confirmed income − donations already given.
- **Unallocated** = maaser due − donations planned but not yet given.
- Recurring schedules create their records as planned ones, which you confirm when the money actually moves.

## Running it

```
npm install
npm run dev        # app on http://localhost:5173/app/
npm run api:dev    # api on http://localhost:8787
```

`DEV_AUTH=1` on the API enables a local-only sign-in that skips Google, for development.
