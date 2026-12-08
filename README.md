# kinako

A Cloudflare terminal in your pocket (formerly CF Term). A single Worker that serves a phone-first terminal PWA
for managing Workers, KV, DNS and deploying straight from GitHub.

Deploy from kinako itself:

    gh-deploy coye2/cf-term

Secrets (set once, kept by every deploy): `CF_API_TOKEN`, `CF_ACCOUNT_ID`, `TERM_KEY`, `GH_TOKEN`.
The Worker keeps its name `cfterm`, so the address stays https://cfterm.pwr97pnmkn.workers.dev.
