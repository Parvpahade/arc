# Arc

A private money app that lives on your phone. Accounts, cash, cards, spending, shared bills, bank message and statement import, and a small assistant that answers from your own entries.

There is no server and no login. Everything is kept in the phone's own storage. Two things are optional and off until you set them up: a backup to your own Google Sheet, and your own Gemini key for harder questions.

## Run it

```
npm ci
npm test          # money, storage, files and sync
npm run build     # the finished site goes to dist/
npm run screens   # every screen in WebKit, Linux only, see tests/screens/all.sh
```

The build uses relative links, so `dist/` works from any folder, such as `/arc/` on GitHub Pages.

## Licences

See THIRD-PARTY.md.
