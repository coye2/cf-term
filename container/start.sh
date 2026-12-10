#!/bin/bash
# Boot: bring back the saved home folder, reinstall the packages added with `pkg`, then serve a
# tmux session over WebSocket (ttyd) on port 7681. The home folder is saved every 2 minutes
# while it changes, and once more when Cloudflare stops the box.
export HOME=/root
cd "$HOME"
if [ -n "$SYNC_URL" ]; then
  if curl -fsS -m 120 -H "x-home-key: $HOME_KEY" "$SYNC_URL" -o /tmp/home.tgz 2>/tmp/restore.log && [ -s /tmp/home.tgz ]; then
    tar xzf /tmp/home.tgz -C "$HOME" 2>>/tmp/restore.log && echo "home restored" >>/tmp/restore.log
  fi
  rm -f /tmp/home.tgz
fi
[ -f "$HOME/.bashrc" ] || cp /etc/skel/.bashrc "$HOME/.bashrc" 2>/dev/null || touch "$HOME/.bashrc"
grep -q kinako.bashrc "$HOME/.bashrc" || echo '[ -f /etc/kinako.bashrc ] && . /etc/kinako.bashrc' >> "$HOME/.bashrc"
[ -f "$HOME/.profile" ] || echo '[ -f ~/.bashrc ] && . ~/.bashrc' > "$HOME/.profile"
mkdir -p "$HOME/.kinako"
if [ -n "$GH_TOKEN" ]; then
  git config --global credential.https://github.com.helper '!f() { echo username=x-access-token; echo "password=$GH_TOKEN"; }; f'
fi
if [ -s "$HOME/.kinako/packages" ]; then
  ( apt-get update -qq && xargs -a "$HOME/.kinako/packages" apt-get install -y -qq --no-install-recommends ) >/tmp/pkg-restore.log 2>&1 &
fi
touch /tmp/.kinako-saved
( while sleep 120; do kinako-save --quiet --if-changed; done ) &
trap 'kinako-save --quiet; kill $TTYD 2>/dev/null; exit 0' TERM INT
# The agent door (port 7682): only the kinako Worker can reach it, with the box's secret.
HOME=/root python3 /usr/local/bin/agentd.py >/tmp/agentd.log 2>&1 &
# Make sure the tmux session exists even before you open the shell, so agents can use it too.
tmux new-session -d -s main 2>/dev/null || true
ttyd -p 7681 -W -P 25 tmux new-session -A -s main &
TTYD=$!
wait $TTYD
