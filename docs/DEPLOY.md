# Deploying

## API (Fly.io)

One machine, 256MB, with a 1GB volume for the SQLite file. No dedicated IPv4: a shared one is free.

```
fly apps create maasrot
fly volumes create data --region fra --size 1 --app maasrot
fly secrets set JWT_SECRET=<random 48+ chars> GOOGLE_CLIENT_ID=<oauth client id> --app maasrot
fly deploy --app maasrot
```

`ALLOWED_ORIGINS` and `ALLOWED_EMAILS` live in `fly.toml`. Only the account in `ALLOWED_EMAILS` can sign in.

The database file lives at `/data/maasrot.db`; `api/schema.sql` is applied on every boot, so the schema can be extended with `IF NOT EXISTS` statements.

Backups: `fly ssh console -a maasrot -C "sqlite3 /data/maasrot.db .dump" > backup.sql` (or copy the file off the volume).

## App (GitHub Pages)

`.github/workflows/deploy-app.yml` builds on every push to `main` and publishes `dist/` to Pages. It needs two repository variables:

- `VITE_API_BASE` — the API origin, e.g. `https://maasrot.fly.dev`
- `VITE_GOOGLE_CLIENT_ID` — the OAuth web client id

Pages must be set to "GitHub Actions" as its source. The app is served from `/app/`, which `vite.config.ts` sets as its base.

## Google sign-in

1. Google Cloud console → APIs & Services → OAuth consent screen: External, published. Only `openid`, `email`, `profile` are needed, so no verification review.
2. Credentials → Create OAuth client ID → Web application. Authorised JavaScript origins: `https://maasrot.github.io` and `http://localhost:5173`. No redirect URI is needed (the app uses Google Identity Services' ID token flow).
3. Put the client id in the Pages variable above and in the Fly secret `GOOGLE_CLIENT_ID`.

The API verifies the ID token against Google's JWKS, checks the audience, then issues its own 180-day session token, so a browser only talks to Google once.

## First run

The database starts empty. Records are entered in the app; nothing is imported from anywhere.
