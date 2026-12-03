# Fred Meyer auto-clipper

Clips every **in-store** digital coupon and cash-back offer on your Fred Meyer card, every morning,
from your Mac mini. Each run is logged to `~/.fredmeyer-clipper/logs/`.

```
Mac mini (launchd, 6:15am daily)
  real Chrome + saved login
  └─ fredmeyer.com JSON API (list + clip) ──▶ ~/.fredmeyer-clipper/logs/run-*.json
```

Why it runs on your Mac instead of Cloudflare: fredmeyer.com is behind Akamai bot protection.
Requests from a real Chrome on your home internet, with your real cookies, pass. Requests from
datacenter servers usually don't.

## Mac mini setup

```sh
cd clipper
npm install
cp .env.example .env          # set FM_EMAIL and FM_PASSWORD
npm run login                 # Chrome opens → sign in once (handles CAPTCHA / texted code)
npm run dry-run               # lists what it *would* clip; touches nothing
npm run clip                  # the real thing
npm run set-password          # optional: Keychain password for automatic re-login
npm run install-schedule      # daily at 6:15am via launchd
```

The Mac mini needs a user logged in to the desktop (launchd runs Chrome in your GUI session).
Logs and per-run JSON files go to `~/.fredmeyer-clipper/logs/`.

If the session expires and auto re-login fails, you get a macOS notification. Run `npm run login` again.

## Optional: Cloudflare status page (not used)

```sh
cd site
npm install
npx wrangler login
npx wrangler kv namespace create REPORTS      # paste the id into wrangler.toml
npx wrangler secret put REPORT_TOKEN          # any long random string, e.g. `openssl rand -hex 32`
npx wrangler secret put DASHBOARD_PASSWORD
npm run deploy
```

Put the deployed URL + `/api/report` and the same token into `clipper/.env`.

## Rules

- Only offers whose `modalities` include `IN_STORE` and that aren't already clipped.
- Clip order is decided by `prioritize()` in `clipper/src/policy.mjs`. This matters because of clip limits.
- Limits: if one kind (coupons or cash back) fails 3 times in a row, that kind stops and the other
  keeps going. The site's error text is shown on the status page, so you can see the actual limit.
