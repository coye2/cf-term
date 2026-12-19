<p align="center">
  <img src="docs/icon.png" width="160" alt="kinako mascot">
</p>

<h1 align="center">kinako</h1>

<p align="center">
  <b>A Cloudflare terminal in your pocket.</b><br>
  Put websites and Workers online, deploy straight from GitHub, and open a real Linux shell, all from your phone.
</p>

<p align="center">
  <a href="https://cfterm.pwr97pnmkn.workers.dev"><b>Open kinako</b></a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#commands">Commands</a> ·
  <a href="#linux-shell">Linux shell</a> ·
  <a href="#security">Security</a> ·
  <a href="#questions">Questions</a>
</p>

---

## Quick start

1. Open **https://cfterm.pwr97pnmkn.workers.dev** in Safari, tap **Share → Add to Home Screen**.
2. Open it and tap **Start here**. The tour walks you through each step.
3. Run `connect` and follow the steps to make a Cloudflare token ("Edit Cloudflare Workers" template).
4. Optional: run `github` to add a GitHub token, so you can deploy your repos.

Stuck? Type `help`, `help <command>`, or `faq <word>`.

## What you can do

| You want to… | Type |
| --- | --- |
| See your Workers | `workers` |
| Write a new Worker and put it online | `new hello` |
| Change one (Save puts it online) | `edit hello` |
| Publish a website from files or a .zip | `site my-site` |
| Deploy a GitHub project | `gh-deploy owner/repo` |
| Commit files to GitHub | `gh-push owner/repo "message"` |
| Send files from your phone to your PC | `send-to-pc` |
| Get a web address | `url hello` |
| Domains, DNS, cache | `zones`, `dns example.com`, `purge example.com` |
| Cloud storage (KV) | `kv ls`, `kv put notes hello world` |
| Real Linux shell (owner) | `shell`, `pwsh` |
| Change the colours | `theme sakura` |

## Commands

Every command is explained in the app with examples: `help <command>`. `help all` lists them by group:
getting started, account, Workers & websites, storage & DNS, GitHub, Linux shell, power tools
(`api`, `curl`, `js`), scripts & shortcuts. Commands can be chained with `;` and `&&`, saved as scripts,
and PowerShell-style names (`Get-Workers`, `Publish-Site`) work too.

## Linux shell

For the owner of a kinako: `shell` opens a real Debian computer in a Cloudflare Container, like Termux.

- bash in tmux (close kinako, come back, your session is still there)
- `pkg install <name>`, remembered and reinstalled on every start
- PowerShell 7 (`pwsh`), git, gh, node, python, ssh, vim, nano, curl, build tools
- `git push` and `gh` already signed in
- your home folder is saved every 2 minutes and when the box sleeps (`save` saves now)
- an iOS key bar: Esc, Ctrl, Alt, Tab, arrows, PgUp/PgDn, paste, text size
- sleeps 15 minutes after you leave, so you only pay for time in use

It needs the Workers Paid plan and a Cloudflare token with **Workers Containers: Write**. Run
`shell-setup` once; after that every push to `main` rebuilds it through
[`deploy.yml`](.github/workflows/deploy.yml).

## AI agents

Let Claude, ChatGPT, Cursor, Takumi or any script use your Linux box. In kinako run `agent-key <name>`:

- **MCP apps** (Claude, ChatGPT, Cursor): add a custom connector with the URL it gives
  (`https://…/mcp/<key>`). Tools: `run`, `read_file`, `write_file`, `screen` (see your live shell),
  `type` (type into it), `save`.
- **Anything else**: `POST /agent/run` with `Authorization: Bearer <key>` and `{"command":"ls"}`
  (also `/agent/read`, `/agent/write`, `/agent/screen`, `/agent/type`, `/agent/save`).

Each agent has its own key that only reaches the Linux box (not your Cloudflare account). `agents` shows
who used theirs and when; `agent-revoke <name>` cuts one off at once.

## Security

- **Your tokens stay on your phone.** Visitors' Cloudflare and GitHub tokens live in their own browser
  and are sent with each request over HTTPS. The Worker never stores them and never lets a visitor use
  the owner's tokens.
- **Owner login** (`login`) is checked with a constant-time compare and slowed down after a wrong password.
- **The Linux shell is owner-only.** The browser gets a signed ticket that expires in 60 seconds; the
  home-folder sync uses its own key derived from the owner password.
- **No secrets in GitHub.** Deploys prove themselves to kinako with GitHub's signed OIDC token. kinako only
  answers runs of `deploy.yml` on `main` of this repo, started by a push or by hand (never a pull request
  or fork), less than 10 minutes old.
- The app is served with `X-Frame-Options: DENY` and `Referrer-Policy: no-referrer`.

Found a problem? Please open an [issue](https://github.com/coye2/cf-term/issues).

## Run your own

kinako is one Worker (`worker.js`) plus `container/` for the Linux box.

| Setting | Type | What |
| --- | --- | --- |
| `CF_API_TOKEN` | Secret | "Edit Cloudflare Workers" token (+ Workers Containers: Write for the shell) |
| `CF_ACCOUNT_ID` | Text | your account id (optional, found automatically) |
| `TERM_KEY` | Secret | your owner password |
| `GH_TOKEN` | Secret | fine-grained GitHub token, Contents: Read and write |

Without the Linux shell you can deploy kinako from kinako itself:
`gh-deploy coye2/cf-term kinako-lite.jsonc`.

## Questions

The app has the full list (`faq`). The most asked:

- **Is it free?** kinako is. Cloudflare's free plan covers Workers, sites, KV and DNS; the Linux shell needs Workers Paid ($5/month).
- **Do I need to code?** No. `site` publishes files you pick, `gh-deploy` publishes a GitHub project.
- **How do I undo?** Cloudflare dashboard → your Worker → Deployments → roll back.

## License

All rights reserved. The code is public so you can see exactly what kinako does with your tokens, but it
may not be copied, reused or rehosted. See [LICENSE](LICENSE).
