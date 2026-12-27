# Wammu World: your own server

## What you need
- A small Linux server (VPS): 1 CPU and 1 GB RAM, Ubuntu 24.04 or newer. Choose a location near your players.
- Node.js 18 or newer.
- A domain name, needed for HTTPS.
- Players need internet access: the 3D library loads from cdnjs.cloudflare.com and cdn.jsdelivr.net.

## 1. Try it on your own computer
    ADMIN_PASSWORD="choose-a-long-password" node server.js
Windows PowerShell:
    $env:ADMIN_PASSWORD="choose-a-long-password"; node server.js
Game: http://localhost:3000    Console: http://localhost:3000/admin
Open the game in two browser windows side by side to see two players.

## 2. Domain
Buy one from any registrar. In its DNS settings add an A record:
    Name: @     Value: your server's IP address

## 3. On the server (Ubuntu)
Copy this folder to /opt/wammu-world (scp or an SFTP app), then:

    sudo apt update && sudo apt install -y nodejs caddy
    node -v        # must be 18 or newer
    sudo useradd -r -s /usr/sbin/nologin wammu
    sudo chown -R wammu:wammu /opt/wammu-world

If apt cannot find caddy, follow the install page at caddyserver.com.

Create /etc/systemd/system/wammu.service:

    [Unit]
    Description=Wammu World
    After=network.target
    [Service]
    User=wammu
    WorkingDirectory=/opt/wammu-world
    Environment=PORT=3000
    Environment=TRUST_PROXY=1
    Environment=MAX_PLAYERS=20
    Environment="ADMIN_PASSWORD=change-this-to-a-long-password"
    ExecStart=/usr/bin/node server.js
    Restart=always
    [Install]
    WantedBy=multi-user.target

Then:

    sudo chmod 600 /etc/systemd/system/wammu.service
    sudo systemctl daemon-reload && sudo systemctl enable --now wammu

Replace everything in /etc/caddy/Caddyfile with (use your domain):

    yourdomain.in {
        reverse_proxy 127.0.0.1:3000
    }

    sudo systemctl reload caddy

Open ports 80 and 443 in your server's firewall. Do NOT open port 3000.
Caddy gets the HTTPS certificate by itself.

Game: https://yourdomain.in     Console: https://yourdomain.in/admin
Share the game address with friends. They need no account.

## The console
- Web: /admin, from any device, with your password. Use it only over https.
- Terminal: run `node server.js` yourself and type `help`.
  (When it runs as a service there is no terminal prompt, so use the web console.)

## Updating
Replace public/index.html, keeping the line `<script src="net.js"></script>` before the game script.
Then: sudo systemctl restart wammu
Changes do not arrive from Claude automatically.

## Good to know
- The game runs in each player's browser, so a skilled cheater can change their own money or health.
- A ban follows the player's browser. Clearing browser data avoids it; "Ban + IP" is stronger
  but can also block others on the same network.
- Money, progress and outfits are saved in each player's browser. Bans, ranks and powers are saved in state.json. Back it up.
- About 20 players is a sensible limit on a small server (not load-tested).
