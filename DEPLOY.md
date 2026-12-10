# Deploying Conek

This guide is for the person who runs the server: an IT technician or a teacher comfortable with a command line. Everything runs as **one Node.js process** with a **SQLite database file** and a folder of uploads. There is no separate database server.

## 1. What you need

| | Small school (up to ~300 concurrent students) | Notes |
|---|---|---|
| CPU | 2 cores | Converting PowerPoint and Word files uses most of the CPU; live lessons use little. |
| Memory | 2 GB | The app uses about 150–350 MB; LibreOffice needs the rest while converting. |
| Disk | 20 GB + uploads | Videos and presentations take most of the space. Keep as much again free for backups. |
| Software | Docker, **or** Node.js 22.13+, LibreOffice, FFmpeg | The Docker image contains everything. |
| Network | A DNS name and HTTPS | Phone cameras (response cards) and phone pairing need HTTPS. |

Measured on a 2-core virtual machine with the load test in `scripts/load-test.mjs` (the test client ran on the same machine):

| Measurement | Result |
|---|---|
| Teacher adds 150 new students (accounts and passwords) | 2200.7 ms |
| 150 students sign in at the same moment | all done in 2271.8 ms (median 1211 ms · p95 2176 ms · max 2253 ms) |
| Open live connections | 150 in 132.7 ms |
| Join the lesson | 150/150 in 152.9 ms |
| Page change reaches every student | median 6 ms · p95 18 ms · max 18 ms |
| Pen stroke reaches every student | median 7 ms · p95 12 ms · max 12 ms |
| Question appears on every device | 13.2 ms |
| 150 answers sent at once | 150 saved, all in 70.9 ms (median 35 ms · p95 66 ms · max 69 ms) |
| Results reach every student | 64.9 ms |
| Players join the lobby | 150/150 in 216.8 ms |
| Question appears on every player | median 10 ms · p95 24 ms · max 24 ms |
| 150 answers sent at once | median 232 ms · p95 245 ms · max 245 ms |
| From first answer to everyone seeing the reveal | median 232 ms · p95 245 ms · max 245 ms |

With 300 students: everyone signed in within 4.8 s, page changes reached all of them in 15 ms (median), and a quiz question's 300 answers were all in and revealed within 0.6 s. Run the load test on your own server before a big event (see [Load test](#9-load-test)).

## 2. Quick start with Docker (recommended)

```bash
git clone <your copy> conek && cd conek    # or unzip the release
mkdir -p backups && sudo chown 1000:1000 backups                     # the app runs as user 1000 ("node")
cp .env.example .env                                                 # then set DOMAIN (and ADMIN_PASSWORD if you like)
docker compose up -d --build
docker compose logs app | grep -A3 "First administrator"
```

`docker-compose.yml` runs two containers:

- **app**: Conek, with its data in the `ib-data` volume and nightly backups in `./backups`.
- **caddy**: a web server that gets and renews a free HTTPS certificate for `DOMAIN` and forwards traffic, including the WebSocket connections used by live lessons.

Point the DNS name at the server first, and open ports 80 and 443. Sign in as `admin` with the password from the log; you will be asked to change it.

To set the first administrator's password yourself, put `ADMIN_PASSWORD` in `.env` before the first start (it is not printed in the log then).

**Ready-made image.** Once the repository is on GitHub, the *Docker image* workflow publishes `ghcr.io/<your-github-name>/conek` for every version tag (`git tag v1.0.0 && git push --tags`), and an `edge` image for every change on main. In `docker-compose.yml`, replace `build: .` with that `image:` line to skip building on the server. Make the package public under GitHub → Packages if the server pulls it without signing in.

### 2b. Render (hosted, no server to manage)

`render.yaml` describes a Render web service: built from the Dockerfile, health-checked, with a 10 GB persistent disk mounted at `/data` (database, uploads and nightly backups) and a generated `JWT_SECRET`. On GitHub, click **Deploy to Render** in the README (or in Render: **New → Blueprint** and pick the repository). Enter the first administrator's password when asked. Render gives you an `https://….onrender.com` address; add your own domain under **Settings → Custom Domains**.

A paid instance is needed: free instances have no persistent disk, so everything would be lost on restart. Nightly backups go to the same disk, so also download one regularly from **School Settings → Backups**.

### 2c. Conek Lite on GitHub Pages (free, no server)

Conek Lite (in `lite/`) is a browser-only version. Turn on **Settings → Pages → Source: GitHub Actions** in the repository and run the **Conek Lite on GitHub Pages** workflow; it is published at `https://<user>.github.io/<repo>/`. Lite has no accounts or server storage: see the README for what it does instead.

## 3. Without Docker

```bash
# Ubuntu / Debian
sudo apt install libreoffice-impress libreoffice-writer ffmpeg fonts-crosextra-carlito fonts-crosextra-caladea fonts-liberation2
# Node.js 22.13 or newer from https://nodejs.org or your package manager

npm ci && npm run build
sudo useradd --system --home /var/lib/conek conek
sudo mkdir -p /var/lib/conek /var/backups/conek
sudo chown conek: /var/lib/conek /var/backups/conek
sudo cp -r . /opt/conek
sudo cp deploy/conek.service /etc/systemd/system/
sudo systemctl daemon-reload && sudo systemctl enable --now conek
journalctl -u conek | grep -A3 "First administrator"
```

Then put a web server with HTTPS in front. `deploy/nginx.conf` is a complete example for nginx; with Caddy, `deploy/Caddyfile` works if you change `app:3001` to `localhost:3001`.

**The reverse proxy must:** pass the `Host` header unchanged, pass WebSocket upgrades for `/socket.io/`, allow request bodies as large as `MAX_UPLOAD_MB`, and not buffer responses (backup downloads are streamed).

### Plain HTTP on a school network

Possible but not recommended: set `SECURE_COOKIES=false`. Sign-in cookies then travel unencrypted, and phones cannot use their camera for response cards (photo mode still works).

## 4. Settings

| Variable | Default | Purpose |
|---|---|---|
| `PORT` | `3001` | HTTP port |
| `DATA_DIR` | `server/data` | Database, uploads, converted files, LibreOffice profile, signing secret |
| `JWT_SECRET` | generated and saved in `DATA_DIR` | Signs sign-in cookies. Changing it signs everyone out. |
| `ADMIN_LOGIN` / `ADMIN_PASSWORD` | `admin` / random | First administrator, created when no administrator exists |
| `MAX_UPLOAD_MB` | `200` | Upload size limit (documents and media) |
| `SECURE_COOKIES` | `true` when `NODE_ENV=production` | Set to `false` **only** for plain HTTP on a trusted network |
| `TRUST_PROXY` | `loopback` | Which proxies may tell the app the visitor's address (used for sign-in limits and the activity log). `loopback` for a proxy on the same machine; `loopback,uniquelocal` for Docker; or a number of hops / list of addresses. |
| `ALLOWED_ORIGINS` | none | Extra web addresses allowed to make changes, comma-separated, if your proxy changes the `Host` header (e.g. `https://board.yourschool.edu`) |
| `BACKUP_DIR` | off | Folder for nightly backups |
| `BACKUP_KEEP` | `7` | How many nightly backups to keep |
| `BACKUP_HOUR` | `2` | Hour of the nightly backup (server's local time) |
| `LOGIN_IP_LIMIT` | `300` | Failed sign-ins allowed from one address in 15 minutes (a whole school often shares one address). Each account also allows 10 failures per address. |
| `SOFFICE_PATH` / `FFMPEG_PATH` | found automatically | Paths to LibreOffice `soffice` and `ffmpeg` |
| `CONVERSION_TIMEOUT_SEC` | `180` | Maximum time for converting one file |
| `UV_THREADPOOL_SIZE` | `4` | Threads for password checks and file work; raise to the number of CPU cores on larger servers |

## 5. Backups

A backup is **one `.tar` file** containing a consistent copy of the database and every uploaded file, plus a `backup.json` describing it. Backups can be made while lessons are running. Sign-ins are not included, so after a restore everyone signs in again.

Three ways to make one:

1. **Nightly, automatically:** set `BACKUP_DIR` (the Docker setup writes to `./backups`). The newest `BACKUP_KEEP` files are kept. Administrators see them under **School Settings → Backups**.
2. **From the browser:** **School Settings → Backups → Download a backup now** (administrators only; logged in the Activity Log).
3. **From the command line:** `npm run backup -- /path/to/folder` (Docker: `docker compose exec app npm run backup`).

**Copy backups off the server**, for example with your existing backup system, `rclone` to cloud storage, or a USB drive. A backup that only lives on the same disk does not protect against that disk failing.

The file is a standard tar archive: `tar -tf conek-backup-….tar` lists it.

### Restoring

```bash
# 1. Stop the server
sudo systemctl stop conek              # or: docker compose stop app
# 2. Check the file (changes nothing)
npm run restore -- /path/to/conek-backup-2026-12-10-0200.tar
# 3. Restore it
npm run restore -- /path/to/conek-backup-2026-12-10-0200.tar --yes
# 4. Start the server
sudo systemctl start conek
```

With Docker: `docker compose run --rm app npm run restore -- /backups/<file>.tar --yes`, then `docker compose start app`.

The restore checks the file is complete and comes from the same or an older version, moves the current database and uploads to `DATA_DIR/before-restore-<time>/` (delete that folder once you are happy), unpacks the backup and checks the database. A newer database is upgraded automatically when the server starts.

**Test a restore** on a spare machine once a term, so you know the backups work.

## 6. Updating

```bash
npm run backup                                     # 1. back up first
git pull   # or unzip the new release over the old one, keeping DATA_DIR
npm ci && npm run build
sudo systemctl restart conek           # Docker: docker compose up -d --build
```

The database is upgraded automatically on start. Update outside lesson time: live lessons reconnect by themselves after a restart, but anything typed in the few seconds of the restart may need retyping.

## 7. Security checklist

- [ ] HTTPS with a valid certificate; port 3001 not reachable from outside (only the proxy talks to it).
- [ ] First administrator password changed; one administrator account per person.
- [ ] **School Settings**: turn off self sign-up for teachers and students unless you need it.
- [ ] `TRUST_PROXY` matches your setup, so sign-in limits see real addresses.
- [ ] Nightly backups on and copied off the server.
- [ ] Operating system updates on (e.g. `unattended-upgrades`), and the app updated each release.
- [ ] `DATA_DIR` readable only by the service user (it holds the database and the signing secret).

What the app does for you:

- Passwords are hashed with scrypt (older bcrypt hashes are upgraded at the next sign-in). Sign-ins are stored on the server: signing out, a password change or reset, and deactivating an account end them on every device and close their live connections at once. **Account Settings → Signed-in devices** lists a person's sign-ins and can sign out the others.
- Repeated failed sign-ins are limited per account and per address. Unknown logins and wrong passwords get the same answer, in the same time.
- Cookies are `HttpOnly`, `SameSite=Lax` and `Secure` over HTTPS. Changes and live connections are only accepted from the app's own web address. A Content Security Policy (scripts only from the app itself) and other security headers are sent on every page.
- Each live connection is limited to bursts of 200 messages (refilled at 50 a second).
- Students' uploaded files are checked by content, not by name, and stored under random names. Student formulas cannot add HTML styles or links.
- Dependencies are checked with `npm audit` (0 known vulnerabilities at release).

## 8. Monitoring

- `GET /api/health` returns `{"ok":true}`; the Docker image uses it as its health check.
- Logs go to standard output (`journalctl -u conek`, `docker compose logs app`): start-up, conversions, nightly backups and errors.
- **Activity Log** (administrators) records sign-ins, account changes, uploads, sessions and backup downloads.
- The server stops cleanly on `SIGTERM`/`SIGINT`: it closes live connections, finishes requests in progress (up to 10 s) and writes the database journal back before exiting.

## 9. Load test

Run against a test copy (it creates a class and student accounts):

```bash
TEACHER=teacher:password STUDENTS=150 BASE_URL=https://test-board.yourschool.edu node scripts/load-test.mjs
```

It prints a table like the one in section 1. Archive the "Load test" class afterwards.
