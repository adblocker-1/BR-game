# Kumo Royale – anime battle royale in the browser

![Free fall over Mountain Valley](docs/screenshots/hero.jpg)

Kumo Royale is an original, anime-inspired 3D battle royale for desktop browsers. Every match is played in first person, in single player against AI or online with other people. Free seats are always filled with AI opponents, so a match never waits for a full lobby.

- **Three maps:** Mountain Valley (50 players), Cherry Grove (32 players, quick rounds) and Tokyo (100 players), plus a training ground.
- **Solo, Duo and Squad**, with knock-downs, revives, pings, team chat, parties, friends and private lobbies.
- **Accounts with progression:** levels, achievements, skins, profile page, leaderboard and Ranked seasons.
- **Runs on one Node.js server:** game, API and WebSocket share one port. SQLite stores accounts and statistics. No external service is needed at runtime.

| | |
|---|---|
| **Backend** | Node.js 22 LTS, Express 5, Socket.IO 4, SQLite (`better-sqlite3`) |
| **Frontend** | Three.js, built with Vite |
| **Platform** | Desktop browser with WebGL, mouse and keyboard or a game controller |

The game itself is in English. The legal notice and privacy policy stay in German, because the operator is based in Germany. Server logs and code comments are in German.

---

## Contents

1. [A tour of the game](#1-a-tour-of-the-game)
2. [Controls](#2-controls)
3. [Quick start (local)](#3-quick-start-local)
4. [How it works](#4-how-it-works)
5. [Project structure](#5-project-structure)
6. [Configuration](#6-configuration)
7. [Installing on an Ubuntu/Debian server](#7-installing-on-an-ubuntudebian-server)
8. [Access from the internet](#8-access-from-the-internet)
9. [Running permanently with systemd](#9-running-permanently-with-systemd)
10. [SQLite database](#10-sqlite-database)
11. [Legal notice and privacy policy](#11-legal-notice-and-privacy-policy)
12. [Verification and troubleshooting](#12-verification-and-troubleshooting)
13. [Assets, licences and Claude Code skills](#13-assets-licences-and-claude-code-skills)

---

## 1. A tour of the game

### Start screen

![Start screen with sign-in and guest play](docs/screenshots/login.jpg)

Before the main menu you sign in, create an account (only a username and a password) or play as a guest. Guests get a name like `Player1234`, cannot pick their own name and do not appear on the leaderboard. "Keep me signed in" skips this screen for 30 days.

### Main menu

![Main menu with character, map and mode selection](docs/screenshots/main-menu.jpg)

1. **Character (left):** six characters with different stats and an ability on `V`. Drag the 3D model to turn it.
2. **Map and mode (right):** pick Mountain Valley, Cherry Grove or Tokyo, then Solo, Duo or Squad.
3. **Play:** *Single player* starts at once against AI. *Multiplayer* joins public matchmaking for the chosen map and mode. The *Ranked* switch (accounts only) and the *Training* button sit below.
4. **Private games:** "+ Private lobby" creates a lobby with its own code. Anyone who enters that code under *Room code* joins it.
5. **Top bar:** What's new (in-game changelog), Friends, Quests, Leaderboard, Replays, Profile and Settings.
6. **Weekend events** (Sniper Showdown, Rocket Mayhem, Team Deathmatch) show up as a switch above the play buttons when one is running.

| Character | Role | Stats | Ability (`V`) |
|---|---|---|---|
| Kaito | Storm Runner | 85 HP, +10 % speed | Storm Dash: dash about 8 m |
| Ren | Silver Blade | stronger blade, a bit faster | Phantom Veil: nearly invisible beyond 12 m for 5 s |
| Takeshi | Spark Warden | 130 HP, slower | Spark Dome: stops all bullets and rockets for 8 s |
| Aiko | Sky Pilot | climbs, jumps and glides better | Sky Lift: launches you about 7 m up |
| Yuna | Sunset Tactician | a fourth weapon slot | Rally: heals you and teammates within 10 m |
| Hikari | Moonlight Sharpshooter | more accurate, stronger headshots | Recon Pulse: reveals enemies within 80 m for 6 s |

### Lobby

![Private lobby for a squad match](docs/screenshots/private-lobby.jpg)

The lobby lists all players and the teams. A public lobby starts after 30 seconds or when the host (★) clicks *Start now*. A private lobby waits for the host, and the map and mode can still be changed. The lobby has its own chat.

### Dragon flight and parachute

![Free fall over Tokyo with the altimeter](docs/screenshots/tokyo-freefall.jpg)

Everyone starts on the back of a cloud dragon that flies across the map at 160 m (dashed line on the minimap). Press `Space` to jump off. In free fall `WASD` steers and `Shift` dives. `Space` opens the parachute, and it opens on its own 20 m above the ground. The altimeter on the right shows height and falling speed.

### The HUD and the big map

![Big map held in both hands](docs/screenshots/big-map.jpg)

- **Top left:** minimap with the current and next zone, zone phase and timer.
- **Top right:** players alive, your eliminations and the kill feed.
- **Bottom left:** name, health, shield, armor, heal items and the ability cooldown. In Duo and Squad the team is shown above it.
- **Bottom right:** weapon cards with rarity and ammo, grenades below.
- **`M`** opens the big map in your character's hands, with grid squares, landmarks, your team and the way to the zone.

The zone shrinks in six phases that get faster each time. After that the last small zone wanders and closes completely. Outside the zone you lose health.

### Weapons and the training ground

![Training ground with a rifle and targets](docs/screenshots/training-ground.jpg)

There is an Energy Blade (always with you) and ten guns. Every gun comes in up to four rarities (Common, Rare, Epic, Legendary) with better damage, spread and range. Picking up a better copy of the same gun upgrades it. Guns have magazines and reload animations, and attachments (scopes, silencers, extended magazines) drop as loot.

| Weapon | Best range | Notes |
|---|---|---|
| Energy Blade | melee | half the damage ignores the shield |
| Cherry Pistol | 25–90 m | very accurate, headshot ×1.75 |
| Whirlwind SMG | 0–18 m | highest fire rate, falls off after 12 m |
| Typhoon Shotgun | 0–8 m | 8 pellets |
| Storm Auto Shotgun | 0–14 m | semi-automatic, 6 pellets |
| Sky Rifle | 15–70 m | spread grows with sustained fire, shoot in bursts |
| Thunder Revolver | 10–70 m | slow, hard single shots, headshot ×2 |
| Thunderstorm LMG | 10–40 m | large magazine, spread grows quickly |
| Falcon Eye DMR | 70–150 m | semi-automatic marksman rifle, headshot ×1.8 |
| Moonlight Sniper Rifle | 60 m and more | no spread, bolt action, headshot ×2 |
| Phoenix Launcher | – | legendary only, rockets with splash damage |

The **training ground** (*Training* in the menu) is a shooting range with every weapon on racks behind you, infinite ammo and targets from 10 to 150 m, some moving or crouching. You always train alone. `N` and `B` switch time of day and weather.

### Loot, armor and supply drops

![An opened supply drop with loot](docs/screenshots/supply-drop.jpg)

Loot glows in the colour of its rarity. Besides weapons there are vests and helmets, bandages, medkits, shield potions, backpacks (more room for ammo and items), frag and smoke grenades. During the match supply drops fall from the sky with legendary loot. Wooden cover can be shot to pieces.

### Teams, pings and chat

![Squad with pings and team chat](docs/screenshots/squad-pings-chat.jpg)

In Duo and Squad there is no friendly fire. A player who loses all health is knocked down and can be revived by a teammate with `E`. The team is out only when nobody is left standing. Middle click or `Z` places a ping on an enemy, loot, a vehicle or a place, and `Enter` opens the team chat. AI teammates follow you, revive you and run to your pings.

### Vehicles

![Motorbike, jeep and sports car](docs/screenshots/vehicles.jpg)

Tokyo has jeeps, sports cars and motorbikes, Mountain Valley has motorbikes, and Cherry Grove has no vehicles. `F` gets in and out and `X` switches seats. Passengers can lean out and shoot. Vehicles take damage and explode when destroyed.

### More features

- **Tokyo** has a Shinkansen on the elevated railway, ruins and fires that hurt.
- **Moving around:** sprint, slide, double jump, climbing walls (hold `Space`), ziplines, jump pads, and radio towers that bring eliminated teammates back by parachute (Duo and Squad).
- **Day and night, rain, fog, snow and storm** change from match to match.
- **Killcam:** after you are eliminated you see the last 5 seconds from your opponent's view.

  ![Killcam after being eliminated](docs/screenshots/killcam.jpg)

- **Replays:** watch past matches in first person or with a free camera, and share them as a link or file.
- **Progression (accounts only):** XP and levels 1–100, 19 achievements, character and weapon skins, a profile page with statistics, daily and weekly quests.
- **Ranked (multiplayer, accounts only):** an entry cost in Ranked Points, tiers from Bronze to Master and 56-day seasons.
- **Victory slow motion** and a full-screen victory picture for the last player or team.
- **Sound:** procedural sound effects with spatial audio and the menu music "Wolkenweg", all generated in the browser.

### Settings

![Graphics settings](docs/screenshots/settings-graphics.jpg)

*Settings* has four tabs:

- **General:** mouse sensitivity, killcam and a short controls overview.
- **Graphics:** presets from Low to Ultra (with an automatic choice for your device) and single values for resolution, shadows, view distance, grass, textures and more. Ultra uses realistic 4K textures. The game warns you if the browser is not using your graphics card.
- **Sound:** master, effects and music volume.
- **Keys:** every action can be bound to two keys and a controller button.

![Key bindings for keyboard, mouse and controller](docs/screenshots/settings-keys.jpg)

---

## 2. Controls

Default keyboard and mouse bindings. All of them can be changed under *Settings → Keys*.

| Key | Action |
|---|---|
| `W` `A` `S` `D` | Move (in free fall: steer) |
| Mouse | Look and aim (click into the game first) |
| `Shift` | Sprint (in free fall: dive) |
| `Space` | Jump, double jump; on the dragon: jump off; in free fall: open the parachute; hold at a wall: climb |
| `C` | Crouch (hold); while sprinting: slide |
| Left click | Attack / shoot |
| Right click | Aim / scope (hold) |
| `R` | Reload |
| `E` | Pick up, swap weapon, use zipline or radio tower, revive a teammate |
| `V` | Character ability |
| `F` | Enter / exit a vehicle; driving: `W` gas, `S` brake/reverse, `A` `D` steer, `Space` handbrake |
| `X` | Switch seat in a vehicle |
| `G` / `H` | Frag / smoke grenade (hold to aim, release to throw) |
| `Q` | Heal with the best item; `5` bandage, `6` medkit, `7` shield potion |
| `1` `2` `3` (`4` for Yuna) / mouse wheel | Choose weapon (`1` = Energy Blade) |
| `Tab` | Player list |
| `M` | Big map |
| Middle click / `Z` | Ping |
| `Enter` | Chat |
| `Esc` | Release the mouse (menu to leave the match) |

**Controller:** any controller that the browser's Gamepad API knows works, with Xbox names in the menus. The left stick moves, the right stick looks, `RT` shoots, `LT` aims, `A` jumps, `LB` uses the ability and `RB` switches to the next weapon. Sensitivity, inverted look and vibration are under *Settings → Keys*.

---

## 3. Quick start (local)

Requires Node.js **22.12** or newer.

```bash
git clone https://github.com/adblocker-1/Kumo_Royale.git
cd Kumo_Royale
npm ci            # installs the exact versions from package-lock.json
npm run build     # builds the frontend into dist/
npm start         # http://localhost:3000
```

For development with hot reload:

```bash
npm install
npm run dev       # Node server on port 3000 (with --watch) and Vite on port 5173
# open http://localhost:5173 (Vite forwards /socket.io and /api to port 3000)
```

Other scripts:

| Command | What it does |
|---|---|
| `npm test` | Unit tests and a complete AI match without network |
| `npm run smoke` | End-to-end test against a running server (HTTP, single player, multiplayer, disconnect) |
| `npm run check` | Build and tests in one go |
| `node scripts/round-times.js tokio 6` | Simulates rounds and measures how long they take on a map |
| `npm run reset-players` | Clears the old leaderboard (see [SQLite](#10-sqlite-database)) |

---

## 4. How it works

```
Browser (Three.js)                          Node.js server (authoritative)
──────────────────                          ──────────────────────────────
Inputs 30×/s  ── Socket.IO "input" ──▶      Room simulation, 30 ticks/s
(keys, view direction, weapon slot)         • movement and collision (shared/world.js)
                                            • hits by ray test, health, shield
Predicts its own movement                   • loot, zone, eliminations, winner
with the same code + reconciliation ◀── "state" ── • AI opponents (same inputs as humans)
Interpolates other players                  • matchmaking, lobbies, parties (RoomManager)
                                            • SQLite: accounts, matches, statistics
```

- **The server is authoritative.** The client only sends key states, view direction and the wanted weapon slot. Positions, hits, damage, ammo, loot, the zone, eliminations and the winner are calculated on the server only. Hits are checked with lag compensation.
- **Shared code (`shared/`).** Map generator (deterministic per seed), movement, collision, vehicles and ray tests run on server *and* client. The client predicts its own movement exactly and reconciles it with the server.
- **Single player** is a private room on the same server: one human plus AI up to the map's player count. It works without other browsers.
- **Multiplayer** uses public matchmaking per map and team size, private lobbies with a code, or a party (up to 4 people, joined by code or invitation).
- **Player count comes from the map:** Mountain Valley 50, Cherry Grove 32, Tokyo 100. Free seats are always filled with AI, and only full teams are formed (for example 48 instead of 50 in Squad). A full Tokyo match costs about 1.5 ms per tick.
- **Anti-cheat:** the server checks movement, fire rate and other values. Matches with cheats do not count, and players are kicked (`ANTICHEAT`).
- **Visibility filter against wallhacks:** each player only receives positions of enemies they can actually see (line of sight, up to 260 m, always within 22 m).
- **Models, animations, effects and sounds** are mostly generated in code. Painted textures, tree and weapon models are fixed files in the repository (see [section 13](#13-assets-licences-and-claude-code-skills)).

### Known simplifications

- One server process keeps all rooms in memory (no horizontal scaling). That is enough for up to 100 players per match and a few dozen rooms.
- Players do not collide with each other. Obstacles are boxes or cylinders.
- AI opponents do not drive and can get stuck on tight inner walls.
- No voice chat (it would need WebRTC with its own TURN server).
- Desktop only. There is no touch control for phones or tablets (removed in version 1.19.0).

---

## 5. Project structure

```
.
├── README.md                  This guide
├── package.json               Dependencies and scripts
├── vite.config.js             Vite: frontend in client/, output to dist/, dev proxy
├── client/
│   ├── index.html             Menus, lobby, HUD, overlays
│   ├── public/                Textures, fonts, models (trees, weapons), portraits, legal pages
│   └── src/
│       ├── main.js            Flow: start screen ↔ menu ↔ lobby ↔ match ↔ result
│       ├── game.js            Scene, interpolation, camera, effects
│       ├── net.js             Socket.IO client
│       ├── prediction.js      Movement prediction and reconciliation
│       ├── input.js, keybinds.js, padNav.js   Keyboard, mouse, controller, key bindings
│       ├── ui.js, hud.css …   Menus and HUD
│       ├── minimap.js, bigmap.js              Minimap and big map
│       ├── auth.js, profile.js, social.js, chat.js, pings.js   Accounts, profile, friends, party, chat, pings
│       ├── replay.js, training.js, changelog.js               Replays, training ground, "What's new"
│       ├── audio.js, music.js                 Procedural sound and menu music
│       ├── graphics.js        Graphics presets and auto detection
│       └── scene/             Characters, weapons, viewmodel, world, Tokyo, vehicles, weather, effects …
├── shared/                    Used by server AND client
│   ├── constants.js           Game constants, zone phases
│   ├── maps.js                Maps: size, zone timing, player count
│   ├── world.js, city.js      Map generator, movement, collision, ray tests
│   ├── weapons.js, attachments.js, gear.js, grenades.js   Weapons and items
│   ├── characters.js, abilities.js, skins.js              Characters, abilities, skins
│   ├── vehicles.js, shinkansen.js, traversal.js           Vehicles, train, ziplines and jump pads
│   ├── teams.js, social.js    Teams, pings, party rules
│   ├── progression.js, ranked.js, quests.js, events.js    XP, Ranked, quests, weekend events
│   └── conditions.js, training.js, replay.js …            Weather, training ground, replay format
├── server/
│   ├── index.js               Express + Socket.IO, validation, flood protection, shutdown
│   ├── config.js              Environment variables and defaults
│   ├── security.js            Client IP behind proxies, origin check, security headers, rate limit
│   ├── auth.js, authRoutes.js Accounts and sessions
│   ├── progress.js, profileRoutes.js   Levels, achievements, skins, statistics, Ranked
│   ├── social.js, replays.js, legal.js, db.js
│   └── game/                  RoomManager, Room, Bot (AI), Zone, anticheat, events, training, validation
├── scripts/                   round-times.js, smoke-test.js, reset-players.js, asset pipelines
├── test/                      node:test test files
├── deploy/                    systemd service, Nginx config, example legal data
└── docs/screenshots/          Screenshots for this README
```

Runtime data (not in the repository): `dist/` (build output), `data/kumo-royale.db` (SQLite), `data/replays/`, `node_modules/`.

---

## 6. Configuration

All settings are environment variables.

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | HTTP and WebSocket port (both on one port) |
| `HOST` | `0.0.0.0` | Network interface. `0.0.0.0` = reachable from other devices. Behind Nginx on the same host: `127.0.0.1` |
| `DB_PATH` | `data/kumo-royale.db` | Path of the SQLite file (relative to the project folder or absolute) |
| `LOBBY_WAIT_SECONDS` | `30` | Wait time of public lobbies before they start on their own |
| `MAX_ROOMS` | `40` | Maximum number of rooms at the same time. Lower it on weak hardware |
| `MAX_CONNECTIONS_PER_IP` | `8` | Protection against connection floods |
| `MAX_ROOMS_PER_IP` | `3` | Matches one IP address may run at the same time |
| `TRUST_PROXY` | `0` | Set to `1` behind Nginx. `X-Forwarded-For` is only used when the connection comes from `127.0.0.1`/`::1` or `TRUSTED_PROXIES`; forged headers from direct clients are ignored |
| `REAL_IP_HEADER` | empty | Behind Cloudflare: `CF-Connecting-IP` (only with `TRUST_PROXY=1`). Otherwise all players share the Cloudflare address and its limits |
| `TRUSTED_PROXIES` | empty | Comma-separated IPs of further trusted proxies (e.g. Nginx on another machine) |
| `ALLOWED_ORIGINS` | empty | Extra browser origins allowed to connect, comma-separated (e.g. `https://game.example.com`). Default: only the address the page was loaded from |
| `LEGAL_INFO` | `impressum.json` next to the database | JSON file with the operator details for the legal pages |
| `ANTICHEAT` | `on` | `on` = matches with cheats do not count and the player is kicked, `log` = only log, `off` = disabled |
| `REPLAY_DIR` | `replays/` next to the database | Folder for replays |
| `REPLAY_DAYS` / `REPLAY_MAX` / `REPLAY_MAX_MB` | `14` / `500` / `2000` | How long, how many and how much disk space replays may use |
| `ADMIN_PASSWORD` | empty (panel off) | Password for the admin panel at `/admin` (at least 12 characters). Without it `/api/admin` answers 404 |
| `ADMIN_IPS` | empty | Optional: only these addresses (comma-separated) can open the admin panel |
| `REGION` / `REGION_NAME` | `eu` / `Europe` | Region of this server, shown in the menu and on `/status` |
| `REGIONS` | empty | All regions for the region picker: `id\|Name\|https://url`, comma-separated, e.g. `eu\|Europe\|https://kumo.example.de,us\|North America\|https://us.kumo.example.de` |

### Status page and admin panel

- **`/status`** is public: online state, players online and in matches, a 24-hour chart, server load (time per simulation step), services, the operator notice, the current event and your ping. With `REGIONS` it also shows every region. The data comes from `GET /api/status` (no names or addresses, CORS open so other regions can read it), `GET /api/ping` and `GET /api/regions`.
- **`/admin`** needs `ADMIN_PASSWORD`. It shows all matches and lobbies with their players, everyone online, account search, anti-cheat reports, bans and a log of every admin action. You can kick players, close rooms, ban accounts (1 h to permanent, optionally also the current address for at most 7 days, stored only as an HMAC), start or stop an event for 15 min to 72 h, send an announcement banner to everyone online and set a notice for `/status` and the menu.
- **Admin security:** the session is a random token in the `kumo_admin` cookie (`HttpOnly`, `SameSite=Strict`, `Path=/api/admin`, `Secure` over HTTPS), valid 12 h and ending after 2 h without activity or on restart. 5 wrong passwords per address and 30 in total per 15 minutes lock the login. Changes are only accepted as JSON from the game's own origin.

### Built-in protection

- **Rate limits:** connections and rooms per IP, 40 API requests per 10 s (then HTTP 429), chat and ping limits.
- **Origin check:** Socket.IO connections and sign-in requests from other websites are rejected with HTTP 403.
- **Security headers:** Content-Security-Policy, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy` and more.
- **Accounts:** unique usernames (3–16 characters, case-insensitive). Names like `Player1234`, `Guest` and AI names are reserved. Passwords (at least 8 characters) are stored only as a salted scrypt hash.
- **Sessions:** random 256-bit token in the `kumo_sid` cookie (`HttpOnly`, `SameSite=Strict`, `Secure` over HTTPS). The database only knows its SHA-256 hash. "Keep me signed in" lasts 30 days, otherwise the session ends with the browser.
- **Brute force:** after 8 wrong passwords a name is locked for 15 minutes, after 20 failures from one address that address is locked. At most 10 new accounts per address and hour.
- **Crashes:** on an unexpected error the server logs it, closes the database cleanly and exits. systemd restarts it after 3 s.

---

## 7. Installing on an Ubuntu/Debian server

Tested with Node.js 22 LTS (at least **22.12**) on Ubuntu 22.04/24.04 and Debian 12.

```bash
# 1) System packages (build-essential + python3 only as a fallback if better-sqlite3 has to be compiled)
sudo apt-get update
sudo apt-get install -y ca-certificates curl gnupg build-essential python3 git rsync

# 2) Node.js 22 LTS from the official NodeSource repository
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs
node -v      # must show v22.12.0 or newer

# 3) System user and target folder
sudo useradd --system --create-home --home-dir /opt/kumo-royale --shell /usr/sbin/nologin kumo

# 4) Copy the project files, one of these two ways:
#    a) from your own computer (run inside the project folder):
#       rsync -av --exclude node_modules --exclude dist --exclude data ./ USER@SERVER:/tmp/kumo-royale/
#       then on the server: sudo rsync -a /tmp/kumo-royale/ /opt/kumo-royale/
#    b) with git on the server:
#       sudo git clone https://github.com/adblocker-1/Kumo_Royale.git /opt/kumo-royale-src
#       sudo rsync -a /opt/kumo-royale-src/ /opt/kumo-royale/
sudo mkdir -p /opt/kumo-royale/data
sudo chown -R kumo:kumo /opt/kumo-royale

# 5) Install, build, test (as user kumo)
cd /opt/kumo-royale
sudo -u kumo npm ci
sudo -u kumo npm run build
sudo -u kumo npm test

# 6) Start in the foreground (stop with Ctrl+C)
sudo -u kumo env PORT=3000 HOST=0.0.0.0 npm start
```

Then open `http://localhost:3000` on the server, or `http://<server-ip>:3000` from another device (`hostname -I` shows the IP).

Quick check in a second terminal:

```bash
curl http://localhost:3000/api/health     # {"ok":true,...,"db":true,...}
cd /opt/kumo-royale && npm run smoke      # end-to-end test
```

For permanent operation see [section 9](#9-running-permanently-with-systemd).

**Installing an update:** copy the new files to `/opt/kumo-royale`, then

```bash
cd /opt/kumo-royale && sudo -u kumo npm ci && sudo -u kumo npm run build && sudo systemctl restart kumo-royale
```

Reload open browser windows afterwards.

---

## 8. Access from the internet

### Option A: direct (simplest, e.g. in a LAN or for testing)

With `HOST=0.0.0.0` the server listens on all interfaces. Open the port in the firewall:

```bash
sudo ufw allow OpenSSH          # don't lock yourself out!
sudo ufw allow 3000/tcp
sudo ufw enable
```

On cloud servers also open TCP 3000 in the provider's firewall. At home the router has to forward port 3000. Players open `http://<public-ip-or-domain>:3000`.

### Option B: behind Nginx (recommended, ports 80/443, HTTPS possible)

```bash
sudo apt-get install -y nginx
sudo cp /opt/kumo-royale/deploy/nginx-kumo-royale.conf /etc/nginx/sites-available/kumo-royale
sudo nano /etc/nginx/sites-available/kumo-royale        # set server_name to your domain or IP
sudo ln -s /etc/nginx/sites-available/kumo-royale /etc/nginx/sites-enabled/kumo-royale
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx

sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'      # ports 80 and 443
sudo ufw delete allow 3000/tcp   # if opened before
sudo ufw enable
```

Then set `HOST=127.0.0.1` and `TRUST_PROXY=1` in the systemd file ([section 9](#9-running-permanently-with-systemd)). Behind Cloudflare also set `REAL_IP_HEADER=CF-Connecting-IP`.

[`deploy/nginx-kumo-royale.conf`](deploy/nginx-kumo-royale.conf) forwards everything to `127.0.0.1:3000` and passes the **WebSocket upgrade** through, which Socket.IO needs:

```nginx
location / {
    proxy_pass http://kumo_royale;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection $connection_upgrade;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 120s;
    proxy_buffering off;
}
```

HTTPS with a free Let's Encrypt certificate (the domain must point to the server):

```bash
sudo apt-get install -y certbot python3-certbot-nginx
sudo certbot --nginx -d game.example.com
```

### Playing together

1. Everyone opens **the same address**.
2. **Public matchmaking:** everyone picks the same map and mode and clicks *Multiplayer* with an empty room code.
3. **Private lobby:** one person clicks "+ Private lobby" and shares the code (or invites friends from the lobby). The others enter the code and click *Multiplayer*. A self-made code like `SAKURA1` works too.
4. **Party:** under *Friends* create a party and share its code. The leader starts for everyone, and in Duo/Squad the party lands in the same team.
5. To test locally, open two browser windows (one normal, one private) on `http://localhost:3000`.

---

## 9. Running permanently with systemd

[`deploy/kumo-royale.service`](deploy/kumo-royale.service) runs the server as user `kumo` with a read-only file system except for `data/`. Adjust `HOST`, `TRUST_PROXY` and the other variables there.

```bash
# Requires section 7 (npm ci, npm run build) and an existing /opt/kumo-royale/data
which node                                      # must be /usr/bin/node, otherwise adjust ExecStart
sudo cp /opt/kumo-royale/deploy/kumo-royale.service /etc/systemd/system/kumo-royale.service
sudo nano /etc/systemd/system/kumo-royale.service   # behind Nginx: HOST=127.0.0.1, TRUST_PROXY=1
sudo systemctl daemon-reload
sudo systemctl enable --now kumo-royale         # start now and on boot

sudo systemctl status kumo-royale               # status
journalctl -u kumo-royale -f                    # follow the logs
sudo systemctl restart kumo-royale              # restart, e.g. after an update
```

---

## 10. SQLite database

- **File:** `data/kumo-royale.db` by default (`/opt/kumo-royale/data/kumo-royale.db` with systemd), changeable with `DB_PATH`. The folder and tables are created on start. `-wal`/`-shm` files appear next to it (WAL mode).
- **No database server needed.** `better-sqlite3` (version 13) ships prebuilt binaries for Linux x64/arm64 (glibc 2.34 or newer, e.g. Ubuntu 22.04+ and Debian 12+, plus musl/Alpine), Windows and macOS. Only on other systems does it need to be compiled: `sudo apt-get install -y build-essential python3 && npm rebuild better-sqlite3`.
- **Tables:** `matches`, `match_players`, `player_stats`, `accounts`, `sessions`, `friend_requests`, `friendships`, `account_progress`, `account_weapon_kills`, `account_map_wins`, `account_achievements`, `ranked_ratings`, `account_quests`, `replays`, `replay_players` and `anticheat_reports`. Old tables like `name_owners` are no longer filled.
- **If the database fails** (library or file cannot be opened), the server still starts. It logs a `[DB]` warning, `/api/health` reports `"db": false`, and the game stays fully playable without statistics.
- **Clearing the old leaderboard** (one-off, from the switch to accounts in 1.23.0): `scripts/reset-players.js` first makes a backup copy, then empties `player_stats` and `name_owners`. Without `--ja` it only shows what it would delete.

  ```bash
  sudo systemctl stop kumo-royale
  cd /opt/kumo-royale && sudo -u kumo DB_PATH=/opt/kumo-royale/data/kumo-royale.db node scripts/reset-players.js        # dry run
  sudo -u kumo DB_PATH=/opt/kumo-royale/data/kumo-royale.db node scripts/reset-players.js --ja                             # delete
  sudo systemctl start kumo-royale
  ```

- **Backup:** stop the service and copy the `.db` file, or run `sqlite3 data/kumo-royale.db ".backup backup.db"` while it is running.

---

## 11. Legal notice and privacy policy

The pages `/impressum` and `/datenschutz` (sources `client/public/impressum.html` and `datenschutz.html`, in German) only contain placeholders like `{{NAME}}` in the repository. Name, address and email live in a JSON file on the server that is not in git. The server fills them in when it serves the page, and changes apply without a restart.

```bash
sudo cp /opt/kumo-royale/deploy/impressum.example.json /opt/kumo-royale/data/impressum.json
sudo nano /opt/kumo-royale/data/impressum.json      # fill in name, strasse, ort, land, email
sudo chown kumo: /opt/kumo-royale/data/impressum.json
```

If the file or a field is missing, the server warns on start (`[Impressum] …`) and the page shows "[Angabe fehlt]". The remaining text (hosting, Cloudflare, supervisory authority, how long Nginx logs are kept) is written directly in `datenschutz.html`.

---

## 12. Verification and troubleshooting

### Verification

```bash
node -v                       # v22.12.0 or newer
npm ci && npm run build       # no errors, dist/index.html exists
npm test                      # all tests green, including a full AI match with exactly one winner
npm start                     # log: "Kumo Royale läuft auf http://0.0.0.0:3000" and "[DB] SQLite-Datenbank geöffnet"
npm run smoke                 # in a second terminal: every step with ✔
SMOKE_URL=https://game.example.com npm run smoke   # the same through Nginx / the internet
```

In the browser:

1. Open `http://<server>:3000`. The menu shows "Online" at the top.
2. **Single player:** pick a character, click *Single player*, click into the game, jump off, pick up a weapon, fight. After the match the result screen appears.
3. **Multiplayer:** a second window or device, both with the same room code. Both see each other in the lobby, the host starts, and both land in the same match.

### Common problems

| Problem | Cause and fix |
|---|---|
| `npm ci` reports `EBADENGINE`, or syntax errors on start | Node.js is too old. Install Node 22 LTS (≥ 22.12) as in section 7. |
| `better-sqlite3`: `gyp ERR!`, `make: not found` | No prebuilt binary for this system. `sudo apt-get install -y build-essential python3`, then `npm rebuild better-sqlite3`. |
| Log `[DB] … NODE_MODULE_VERSION` | The module was built with another Node version: `npm rebuild better-sqlite3`. |
| Port 3000 already in use | Use another port (`PORT=3001 npm start`) or find the process: `sudo ss -ltnp \| grep :3000`. The systemd service may already be running. |
| Page says the frontend has not been built | Run `npm run build` and restart the server. |
| Menu shows the server as offline, matches don't start | The Socket.IO connection fails. Direct: is the port open in the firewall? Behind Nginx: are the `Upgrade`/`Connection` headers and `proxy_http_version 1.1` set? In the browser dev tools, `socket.io/?EIO=4&transport=websocket` must return status **101**. |
| Other devices can't reach the server | Check `HOST=0.0.0.0` (`ss -ltnp` must show `0.0.0.0:3000`), `ufw status`, cloud firewall and router port forwarding. |
| Nginx: `502 Bad Gateway` | The Node service is not running or uses another port: `systemctl status kumo-royale`. |
| `403` on `socket.io` | The page is loaded through another address than the one that reaches the server. Set `proxy_set_header Host $host;` or add the address to `ALLOWED_ORIGINS`. |
| "Too many connections" / "too many matches" from your address | Many tabs or devices behind one IP. Raise `MAX_CONNECTIONS_PER_IP` / `MAX_ROOMS_PER_IP`, and behind Nginx set `TRUST_PROXY=1`. |
| The mouse doesn't move the camera | Click into the game (pointer lock). After `Esc` browsers need about 1 s before locking again. |
| Low frame rate | The game warns when the browser renders without the graphics card: turn on hardware acceleration. Otherwise pick a lower preset under *Settings → Graphics*. |
| Your character rubber-bands | High latency or packet loss. The server is authoritative and corrects the prediction. |
| systemd: `status=226/NAMESPACE` | The `data` folder is missing: `sudo mkdir -p /opt/kumo-royale/data && sudo chown kumo:kumo /opt/kumo-royale/data`. |

---

## 13. Assets, licences and Claude Code skills

- **Painted textures** in `client/public/textures/` (sky, mountains, ground, walls, roofs, foliage and the six faces) were generated once with ElevenLabs image tools from our own descriptions. They show no existing characters or brands.
- **Realistic textures** (Ultra only) come from [ambientCG](https://ambientcg.com) under CC0 and are stored as KTX2.
- **Trees** come from the Quaternius MegaKit (CC0). **Weapon models** come from free sources under CC0/CC-BY; the credits are in `client/public/models/weapons/LIZENZ.txt`.
- The Japanese signs in Tokyo use a subset of Noto Sans JP (`client/public/fonts/`, SIL Open Font License).

The `.claude/` folder contains skills and agents from [Claude Code Game Studios](https://github.com/donchitos/claude-code-game-studios) (version 1.3.0, MIT licence, see `.claude/LICENSE-claude-code-game-studios.txt`). Claude Code loads them automatically when the repository is open. They have no effect on the game: build, server and tests don't depend on them. The automatic hooks, the `settings.json` and the `CLAUDE.md` of that template were deliberately left out.
