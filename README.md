# kinako

A Cloudflare terminal in your pocket (formerly CF Term). A single Worker that serves a phone-first terminal PWA
for managing Workers, KV, DNS and deploying straight from GitHub.

## Use it (anyone)

Open https://cfterm.pwr97pnmkn.workers.dev, add it to your Home Screen, and run `connect`. It walks you through
making a Cloudflare API token (the "Edit Cloudflare Workers" template). For `gh-push` / `gh-deploy`, run `github`
to add a fine-grained GitHub token. Your tokens stay in your own browser: kinako sends them to Cloudflare and
GitHub with each command and never stores them. `disconnect` removes them.

## Owner setup

Deploy from kinako itself:

    gh-deploy coye2/cf-term

Owner secrets (set once, kept by every deploy): `CF_API_TOKEN`, `CF_ACCOUNT_ID`, `TERM_KEY`, `GH_TOKEN`.
They are only used after `login <TERM_KEY>`; visitors can never reach them.
The Worker keeps its name `cfterm`, so the address stays https://cfterm.pwr97pnmkn.workers.dev.

## License

All rights reserved. The code is public so you can see what kinako does with your tokens, but it may not be copied, reused or rehosted. See LICENSE.
