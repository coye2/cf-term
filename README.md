# kinako

A Cloudflare terminal in your pocket. One Worker serves a phone-first terminal for managing Workers, KV, DNS, and deploying straight from GitHub.

## Install

1. Install [Wrangler](https://developers.cloudflare.com/workers/wrangler/) and log in (`npx wrangler login`).
2. In `wrangler.jsonc`, set `name` to the Worker name you want. The default is `cfterm`. Keep that name stable: every later deploy, including self-update, updates the Worker with this name and keeps the same address.
3. Deploy:

       npx wrangler deploy

4. Set secrets once. Deploys keep them.

       npx wrangler secret put CF_API_TOKEN
       npx wrangler secret put CF_ACCOUNT_ID
       npx wrangler secret put TERM_KEY
       npx wrangler secret put GH_TOKEN

   - `CF_API_TOKEN` — API token from the Edit Cloudflare Workers template
   - `CF_ACCOUNT_ID` — account id, from the Workers & Pages overview
   - `TERM_KEY` — a long password you type to log in on the phone
   - `GH_TOKEN` — optional. A GitHub fine-grained token with Contents read and write, for the `gh-*` commands

5. Open `https://<name>.<your-subdomain>.workers.dev` and run `login <your TERM_KEY>`.

For a local session, copy `dev.vars.example` to `.dev.vars`, fill in the secrets, and run `npx wrangler dev`.

## Configure

Two layers. Install settings live in the Worker. Display settings live on the phone.

### Install settings

Plain-text vars. Put them in `wrangler.jsonc` under `vars` so a later `gh-deploy` keeps them. Secrets are always kept. Other bindings come from this file, not from values typed only in the dashboard.

```jsonc
{
  "name": "cfterm",
  "vars": {
    "APP_NAME": "kinako",
    "WORKER_NAME": "cfterm",
    "SELF_REPO": "you/kinako"
  }
}
```

| Var | Default | What it does |
| --- | --- | --- |
| `APP_NAME` | `kinako` | Name in the window title, the prompt, and the installed app label |
| `WORKER_NAME` | the `workers.dev` label, or `cfterm` | Name used in hints such as `secret <name> GH_TOKEN`. Set this when the terminal is on a custom domain |
| `SELF_REPO` | (none) | `owner/repo` shown at startup, so this phone knows which repo updates the terminal |

`config` with no arguments shows the values this install is using.

### On this device

Saved in the browser. They survive deploys and stay on this phone.

    config                         show install and device settings
    config set theme paper         switch theme
    config set prompt "edge>"      prompt, up to 32 characters
    config set history 500         remembered commands, from 20 to 2000
    config reset                   restore theme, prompt, and history
    config reset theme             restore just one
    theme                          list themes
    theme phosphor                 switch theme and save it

Themes: `kinako` (the default warm terminal), `midnight`, `paper`, `phosphor`, `dusk`.

The theme button on the keypad runs `theme`. Tab completion knows the theme names.

## Update from the phone

Self-update deploys this repo onto the same Worker and keeps secrets:

    gh-deploy <owner>/<repo>

The repo's `wrangler.jsonc` `name` has to be the Worker you are updating. A bad edit can break the terminal; the dashboard can always redeploy a known-good version. `GH_TOKEN` has to be set first (`secret <worker> GH_TOKEN`).

## Performance

Icon PNGs are separate modules (`icon-favicon.js`, `icon-192.js`, `icon-512.js`, `icon-apple-touch.js`). The entry module used to statically import every icon — about 392 KB, 296 KB gzipped — before it could serve the page or an API call. A request now loads only the icon it asked for.

Terminal output is appended in one batch per turn. A long listing used to read layout once per line; it now reads layout once per batch.
