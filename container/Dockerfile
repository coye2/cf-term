# kinako's Linux box: a real Debian shell with Termux-style tools, run as a Cloudflare Container.
# Node 22 (NodeSource), not Debian's Node 18: current wrangler and many npm tools need 22+.
FROM --platform=linux/amd64 debian:bookworm-slim
ENV DEBIAN_FRONTEND=noninteractive LANG=C.UTF-8 LC_ALL=C.UTF-8 TERM=xterm-256color
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl wget git openssh-client gnupg nano vim tmux less htop procps psmisc \
      python3 python3-pip python3-venv jq unzip zip xz-utils bzip2 file tree \
      build-essential man-db bash-completion iputils-ping dnsutils netcat-openbsd rsync sqlite3 \
 && curl -fsSL https://deb.nodesource.com/setup_22.x | bash - && apt-get install -y --no-install-recommends nodejs \
 && curl -fsSL https://packages.microsoft.com/config/debian/12/packages-microsoft-prod.deb -o /tmp/ms.deb \
 && dpkg -i /tmp/ms.deb && rm /tmp/ms.deb \
 && curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg -o /usr/share/keyrings/githubcli.gpg \
 && echo "deb [signed-by=/usr/share/keyrings/githubcli.gpg] https://cli.github.com/packages stable main" > /etc/apt/sources.list.d/github-cli.list \
 && apt-get update && apt-get install -y --no-install-recommends powershell gh \
 && curl -fsSL https://github.com/tsl0922/ttyd/releases/download/1.7.7/ttyd.x86_64 -o /usr/local/bin/ttyd \
 && chmod +x /usr/local/bin/ttyd \
 && apt-get install -y --no-install-recommends chromium fonts-noto-color-emoji \
 && npm install -g playwright-core@1.47.2 \
 && rm -rf /var/lib/apt/lists/* /root/.npm
COPY start.sh pkg kinako-save agentd.py review /usr/local/bin/
COPY look.mjs /usr/local/lib/kinako/look.mjs
RUN printf '#!/bin/sh\nexec node /usr/local/lib/kinako/look.mjs "$@"\n' > /usr/local/bin/look
COPY bashrc /etc/kinako.bashrc
COPY tmux.conf /etc/tmux.conf
RUN chmod +x /usr/local/bin/look /usr/local/bin/start.sh /usr/local/bin/review /usr/local/bin/pkg /usr/local/bin/kinako-save /usr/local/bin/agentd.py
EXPOSE 7681 7682
CMD ["/usr/local/bin/start.sh"]
