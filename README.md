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

## Linux shell (owner only)

`shell` opens a real Debian box in a Cloudflare Container: bash in a tmux session, `pkg install …`
(Termux-style, remembered across restarts), git with push already signed in, `gh`, node, python, ssh,
vim/nano, and real PowerShell 7 (`pwsh`). Everything in `~` is saved into the Worker's Durable Object
every 2 minutes and when the box stops (it stops itself 15 minutes after you close the shell).

One-time setup (needs the Workers Paid plan): in the Cloudflare dashboard, edit kinako's API token and
add **Account › Containers: Edit**, then run `shell-setup`. The Worker seals its own token as GitHub
Actions secrets (the token never leaves the Worker) and starts `.github/workflows/deploy.yml`, which
builds `container/` and deploys on every push. Until then, deploy kinako from itself with
`gh-deploy coye2/cf-term kinako-lite.jsonc`.
