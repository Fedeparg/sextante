# Deploying Sextante

Continuous deployment with a **quality gate**, and **pull-based**: a push to `main`
runs `ci.yml` (typecheck, lint, tests and build of both packages) and **only if CI
ends green** does it trigger `.github/workflows/deploy.yml`. That job runs on a
GitHub-hosted runner: it builds the `api`, `web` and `backup` images, pushes them to
GHCR (GitHub Container Registry) tagged with the commit SHA and then moves the tag
**`production`** onto them. On the server, a small script run by cron pulls
`production` and, when it changed, deploys it with `docker compose`, waits for the
healthchecks and rolls back on failure. A reverse proxy in front (nginx, Nginx Proxy
Manager…) terminates TLS and proxies to the `web` service.

The job publishes the **exact commit CI validated** (`workflow_run.head_sha`), not the
branch tip: if new commits land while CI is running, what was validated gets
published and nothing else.

```
push to main ─▶ ci (GitHub runners) ─▶ green? ─▶ deploy (GitHub runner)
                                                  ├─ build api, web, backup
                                                  ├─ push ghcr.io/<owner>/sextante-*:<sha>
                                                  └─ move :production onto them
server (cron, outbound only) ─▶ pull :production ─▶ changed? ─▶ docker compose up, in two phases
                                        ├─ postgres (volume sextante_pgdata)
                                        ├─ migrate (one-shot)
                                        ├─ api  (NestJS, internal network only)
                                        ├─ web  (Next, port WEB_PORT) ◀─ reverse proxy (TLS)
                                        ├─ analytics-db (volume sextante_analytics_pgdata)
                                        ├─ analytics (Umami; dashboard on ANALYTICS_PORT, local network only)
                                        └─ backup (pg_dump → gpg → rclone, daily cron; see §6)
```

**Why pull-based.** GitHub never reaches the server, and nothing on the server runs
code from GitHub Actions. An earlier version deployed through a self-hosted runner that
mounted the Docker socket: on a public repository that is dangerous (a PR from a fork can
bring its own workflow that targets the runner, and the socket is root on the host), and
the runner itself was a container with root on the host. Now the server only needs to
read images from GHCR, and the runtime secrets never leave it.

---

## 1. The deployer on the server

The server keeps three files outside any checkout, readable by root only:

- **The compose file.** `docker-compose.prod.yml` with each `build:` replaced by the
  local image the deployer tags (`sextante-api:latest`, `sextante-web:latest`,
  `sextante-backup:latest`, with `pull_policy: never`). Everything else stays identical
  (project name `sextante`, services, healthchecks, ports, volume names), so switching to
  it does not move any data. It is **never** read from the repository: a change to
  `docker-compose.prod.yml` reaches production only when someone copies it to the server.
  The api image carries a label with the hash of `docker-compose.prod.yml`, and the
  deployer warns while the server copy says it was synced from a different one.
- **The env file** with the variables of §2, secrets included (mode 600).
- **The deploy script**, run as root every few minutes (cron or a systemd timer), under a
  lock so two runs never overlap. Each run:
  1. Pulls `ghcr.io/<owner>/sextante-{api,web,backup}:production`. If they are the images it
     already handled, it stops there. It also waits until the three carry the same
     revision label (CI moves the three tags one after the other).
  2. Compares each image with the one its container runs, ignoring labels (layers and
     run config). Only the services whose image really changed are restarted: a commit
     that only touches the frontend does not restart the API or the backup service.
  3. Tags the image of each running, healthy container as `:previous` (not `:latest`,
     which after a failed deployment is the broken one).
  4. If the api image changes and its migrations differ from the running one's (a label
     with the git hash of `apps/api/drizzle`), or the running one predates that label,
     takes a `pg_dump -Fc` into its state directory first (root only, last 5 kept). If
     the dump fails, nothing is deployed.
  5. Deploys in two phases (see Operations) and waits up to 3 minutes for `api` and `web`
     to report healthy. It also checks that the backup container stays up.
  6. On success, tags the images with the revision's SHA and prunes this project's
     dangling images. On failure, it puts the `:previous` images back, runs the same two
     phases again, and does not retry that revision until `production` moves. If only the
     new backup image fails to stay up, it restores the previous backup image and keeps
     the new `api` and `web`.
  7. Reports the outcome (deployed, rolled back, cannot pull, configuration rejected)
     through the server's notification system, and keeps a log in its state directory.
     The GitHub job only says that `production` moved, not that the server deployed it.

  By hand, as root: `deploy.sh status`, `deploy.sh force` (deploy `production` now, e.g.
  after editing the env file, or to retry a revision that failed) and
  `deploy.sh rollback` (see "Rolling back"). The script and the server's compose file are
  kept with the server's own configuration, not in this repository; this section is what
  any replacement has to do.

**Reading the images.** New GHCR packages are private. Either make the three packages
public (they contain nothing that is not in this public repository: the runtime stages
only, with the public `NEXT_PUBLIC_*` values), or run `docker login ghcr.io` once on the
server with a classic personal access token that has only `read:packages`.

## 2. Configuration and secrets

**Runtime secrets live only on the server**, in the deployer's env file (mode 600, root
only). They are not stored in GitHub: no workflow needs them any more. Values with
special characters are safest single-quoted (`KEY='value'`): compose then takes them
literally, without expanding `$`.

| Variable | What it is | How to generate it |
|---|---|---|
| `POSTGRES_PASSWORD` | Postgres password (hex: it goes inside `DATABASE_URL`, where `/` or `+` break parsing) | `openssl rand -hex 24` |
| `JWT_SECRET` | Signs the session JWT | `openssl rand -base64 48` |
| `RESEND_API_KEY` | Resend API key (sends the magic link) | Resend dashboard |
| `OPENFIGI_API_KEY` | ISIN/ticker → symbol resolution | OpenFIGI account |
| `REVALIDATE_TOKEN` | On-demand wiki revalidation | `openssl rand -base64 32` |
| `BACKUP_GPG_PASSPHRASE` | Encrypts backups (AES256) before uploading them | `openssl rand -base64 32` |
| `RCLONE_CONF_BASE64` | rclone config (access to the target Drive), base64-encoded | See §6 |
| `STRIPE_SECRET_KEY` | Donations; consumed by `api`. Empty/missing = donations disabled | Stripe dashboard → Developers → API keys |
| `ANALYTICS_DB_PASSWORD` | Password of the analytics (Umami) Postgres (hex, same reason) | `openssl rand -hex 24` |
| `ANALYTICS_APP_SECRET` | Signs Umami dashboard sessions and visit IDs | `openssl rand -base64 48` |

**Non-secret runtime values**, in the same env file: `APP_URL`, `EMAIL_FROM`,
`WEB_PORT`, `ANALYTICS_PORT`, `COOKIE_SECURE=true`, `EMAIL_TRANSPORT=resend`,
`RCLONE_REMOTE`, `BACKUP_RETENTION_DAYS`, and the optional tuning variables of the `api`
service in `docker-compose.prod.yml`.

> `APP_URL` must be the exact public origin users browse from. The API rejects
> state-changing requests (sign-in included) that a browser sends from any other origin.
> Over HTTPS browsers send `Sec-Fetch-Site`, so this only bites on plain http: reaching
> the stack directly by LAN IP or a Tailscale name over http gets a 403 on every
> change unless `APP_URL` is that origin.

**Build-time values** (baked into the `web` image by `next build`, so they belong to CI,
not to the server): `NEXT_PUBLIC_SITE_URL` is set in `deploy.yml`;
`NEXT_PUBLIC_DONATIONS_ENABLED` and `NEXT_PUBLIC_ANALYTICS_WEBSITE_ID` are variables of
the **`production` Environment** (**Settings → Environments → production → Environment
variables**). The deploy job declares `environment: production`, whose deployment branch
policy only allows `main`. `NEXT_PUBLIC_DONATIONS_ENABLED=1` turns on the donation button
(leave it empty to hide it); it must go together with `STRIPE_SECRET_KEY` on the server.
`NEXT_PUBLIC_ANALYTICS_WEBSITE_ID` is the site ID in Umami (see §7); when empty, the
tracker is not loaded. Changing one of them takes a new build: run the `deploy` workflow
by hand with *rebuild* ticked (a plain manual run reuses the commit's published images).

> ⚠️ Also keep `BACKUP_GPG_PASSPHRASE` **outside** the server (a password
> manager). Without it the backups are unrecoverable — it is what makes them
> unreadable at the destination, but also to you if you lose it. The same goes for the
> rest of the env file: keep a copy of it in the password manager.

> `JWT_SECRET` must be **fixed and stable**: changing it invalidates every
> session. Set it once.

> With `NODE_ENV=production` the API **refuses to start** if `JWT_SECRET` is the
> development one or shorter than 44 characters, if `COOKIE_SECURE` is not `true`,
> if `APP_URL` does not start with `https://` or if `EMAIL_TRANSPORT` is not
> `resend` (the dev transport logs magic links) (`apps/api/src/config/env.ts`).

## 3. Email (Resend)

Login is passwordless: the API emails a magic link. `EMAIL_TRANSPORT` picks the
transport: `dev` (the default) only writes the link to the log; `resend` really
sends it via [Resend](https://resend.com) and is what production uses (the
server's env file sets `EMAIL_TRANSPORT=resend`, `EMAIL_FROM` and the
`RESEND_API_KEY` secret). With `resend`, if `RESEND_API_KEY` or `EMAIL_FROM` is
missing the API **fails at startup** instead of sending into the void.

`EMAIL_FROM` has no default: it depends on the domain verified in your Resend
account. A **dedicated sending subdomain** (`send.<your-domain>`) is advisable
to isolate the root domain's reputation.

Verifying the domain:

1. In Resend, **Domains → Add Domain** with `send.<your-domain>`.
2. Resend shows the **exact DNS records**; copy them verbatim (the values,
   especially the DKIM key, are generated by Resend and vary by domain and
   region) into your domain's DNS zone.
3. Wait until the domain shows as **Verified** (minutes to a few hours).

| Type | Host (example) | Purpose |
|---|---|---|
| **MX** | `send.<your-domain>` | Return-Path / bounces of the sending subdomain. Required for verification. |
| **TXT (SPF)** | `send.<your-domain>` | Authorises Resend's servers to send on behalf of the domain. |
| **TXT (DKIM)** | `resend._domainkey.send.<your-domain>` (or whatever Resend says) | Signature proving the mail has not been tampered with. |
| **TXT (DMARC)** _(recommended)_ | `_dmarc.send.<your-domain>` | Policy for mail that fails SPF/DKIM. Start lenient: `v=DMARC1; p=none; rua=mailto:you@mail`. |

Check the whole flow by requesting a magic link to your own address: it should
arrive from `no-reply@send.<your-domain>` with the **Entrar en Sextante** ("Sign
in to Sextante") button. The link uses `APP_URL`, so it only works once the public
domain (§5) resolves.

## 4. First deployment

1. Set the `production` environment variables (§2).
2. Merge to `main`. `ci` runs first; once it passes, `deploy` publishes the images and
   moves `production`.
3. On the server: give it read access to the packages (§1), write the compose file and
   the env file (§1, §2), run the deploy script once by hand and then enable its cron.
   The `migrate` service applies the migrations before the API starts.
4. Check: `docker compose ps` in the compose file's directory and
   `curl -fsS http://127.0.0.1:${WEB_PORT}/` on the host.

## 5. Reverse proxy + TLS (last step)

1. Point your domain's DNS at the server's IP.
2. Adapt `docs/nginx/sextante.conf` to your proxy.
3. Issue the certificate, e.g. `certbot --nginx -d <your-domain>` (Let's Encrypt).
4. Check that browsers get a **post-quantum (hybrid) key exchange**, so traffic
   recorded today cannot be decrypted later by a quantum computer. Chrome → DevTools →
   Security should show `X25519MLKEM768`.
   - **nginx / Nginx Proxy Manager terminating TLS:** it needs OpenSSL ≥ 3.5
     (`nginx -V 2>&1 | grep -i openssl`). Allow TLS 1.3 and leave `ssl_ecdh_curve`
     unset (the 3.5 default prefers the hybrid), or set exactly
     `X25519MLKEM768:X25519`. Details in `docs/nginx/sextante.conf`.
   - **Cloudflare in front (proxied or Tunnel):** browser-to-edge is hybrid by default,
     and recent `cloudflared` versions use it for the tunnel too. If the site is proxied
     without a Tunnel, use SSL mode **Full (strict)**. Edge-to-origin is a separate leg:
     Cloudflare can offer the hybrid to origins that support it (OpenSSL ≥ 3.5 on the
     origin proxy), depending on the zone's origin post-quantum setting, so check that
     setting in the dashboard rather than assuming it.

> **Note on port binding.** `docker-compose.prod.yml` publishes
> `${WEB_PORT}:3000` **without an interface prefix**, i.e. on `0.0.0.0`, not just
> on loopback. This is deliberate: a reverse proxy running **in a container**
> cannot reach the host's loopback. If your proxy runs on the host, or you attach
> it to Compose's `sextante` network and proxy to `http://web:3000`, you can (and
> should) change it to `127.0.0.1:${WEB_PORT}:3000`.

## 6. Encrypted backups

The `backup` service (see `docker-compose.prod.yml` + `scripts/backup/`) runs
`pg_dump → gzip → gpg (AES256) → rclone` to the configured destination: one backup
**on start** and then **one daily** (04:00 Europe/Madrid by default), with rotation
(deletes those older than 7 days, configurable with `BACKUP_RETENTION_DAYS`).
**Encryption happens on the server**, so only a `.gpg` that is unreadable without
`BACKUP_GPG_PASSPHRASE` lands at the destination (this is what closes the GDPR
"sub-processor" issue: the storage provider never sees personal data in the clear).

### Connecting the destination (rclone) — done ONCE

`rclone` needs an OAuth token for the destination. You generate it on a machine
with a browser and put it in the server's env file. Example with Google Drive:

1. **Install rclone**: https://rclone.org/install/ (macOS: `brew install rclone`).
2. **Configure the remote** with the same name you use in `RCLONE_REMOTE`:
   ```sh
   rclone config
   # n) New remote
   # name> gdrive
   # Storage> drive            (Google Drive)
   # client_id>                (empty; or use your own, see note)
   # client_secret>            (empty)
   # scope> 3                  (only files created by rclone) or 1 (full access)
   # Edit advanced config> n
   # Use auto config> y        -> opens the browser to authorise
   # Configure as Shared Drive> n
   # y) Yes this is OK
   ```
3. **Create the target folder** (it must match `RCLONE_REMOTE`):
   ```sh
   rclone mkdir gdrive:sextante-backups
   rclone lsd gdrive:
   ```
4. **Export the config as base64** and use it as `RCLONE_CONF_BASE64` (§2):
   ```sh
   base64 -i "$(rclone config file | tail -1)" | tr -d '\n' | pbcopy   # macOS
   # Linux: base64 -w0 "$(rclone config file | tail -1)"
   ```
5. Also create `BACKUP_GPG_PASSPHRASE` (`openssl rand -base64 32`) and store it in
   your password manager (without it nothing can be restored).

> **Note (your own client_id):** with rclone's default `client_id`, Google applies
> shared quota limits. That is enough for daily backups; for robustness, create
> your own OAuth client:
> https://rclone.org/drive/#making-your-own-client-id.

### Restoring a backup

```sh
# 1) Download the .gpg from the destination
rclone copy gdrive:sextante-backups/sextante-YYYYMMDD-HHMMSSZ.sql.gz.gpg .

# 2) Restore (DESTRUCTIVE; asks for confirmation by typing "RESTAURAR").
#    Pass the credentials through the environment, NOT on the command line, so they
#    stay out of the shell history and are not visible in `ps`.
read -rs BACKUP_GPG_PASSPHRASE; export BACKUP_GPG_PASSPHRASE
read -rs PGPASSWORD; export PGPASSWORD
./scripts/backup/restore.sh sextante-YYYYMMDD-HHMMSSZ.sql.gz.gpg
```

> **Test the restore** every now and then (ideally against a scratch DB). A
> backup that has never been restored is not a backup you can trust.

---

## 7. Analytics (Umami)

Self-hosted, cookieless analytics. Umami runs in its own container with **its own
Postgres** (it does not mix with user data and is not part of the §6 backups: it
holds aggregated metrics and losing them compromises nothing). From the public
origin only `/stats/script.js` and `/stats/api/send` exist, which `web` forwards to
`http://analytics:3000` over the internal network; the CSP stays `'self'`.

**The dashboard does NOT go through the public proxy.** It is published on the
host's `ANALYTICS_PORT` (8791 by default): reach it over the local network or
Tailscale, `http://<nas-ip>:8791`. Do not add that port to the reverse proxy.

Setup (once):

1. Add `ANALYTICS_DB_PASSWORD` and `ANALYTICS_APP_SECRET` to the server's env file (§2).
   Without both, `docker compose` refuses the configuration and the deployer does not
   deploy (production stays on the previous version).
2. Deploy. Log in to the dashboard with `admin` / `umami` and **change the password
   immediately**.
3. In the dashboard, *Settings → Websites → Add website* with the public domain.
   Copy the **Website ID** (a UUID) into the `NEXT_PUBLIC_ANALYTICS_WEBSITE_ID`
   variable of the `production` environment.
4. Rebuild (it is baked into the `web` build): run the `deploy` workflow by hand with
   *rebuild* ticked. Check in the browser that
   `/stats/script.js` returns 200 and that the visit shows up under *Realtime*.

Privacy, already configured: the tracker sends neither the query string nor the
hash (shareable calculations carry their values there), honours Do Not Track and
only tracks on the canonical domain; Umami does not store the IP and the visit ID
changes every day (`SALT_ROTATION=day`). The tracked events are in
`src/shared/analytics/track.ts`; if you add one, cover it in the privacy policy
too.

## Operations

- **Updating:** push to `main` → CI and, if it passes, `production` moves and the server
  deploys it within a few minutes. The `sextante_pgdata` volume persists; new migrations
  are applied automatically.
- **Publishing by hand:** *Actions* tab → `deploy` workflow → *Run workflow* on `main`.
  The optional `ref` input publishes a given SHA, which must be on `main` and have passed
  `ci` on a push to `main` (the job checks both and stops otherwise). If that commit's
  images are already in GHCR they are reused, so pointing `production` back at an older
  commit takes seconds; tick *rebuild* to build them again (e.g. after changing a
  `NEXT_PUBLIC_*` variable). There is no "deploy anyway" path: if CI itself is broken, fix
  it, or roll back on the server (below).
- **Redeploying on the server without a new image** (after editing the env file or the
  compose file): `deploy.sh force` as root. Compose recreates what changed.
- **Order of a deployment.** The images are built on GitHub, so the old stack keeps
  serving untouched while they build and while the server pulls them. The server then
  takes the pre-migration dump (below) and starts every service except `web`: `migrate`
  applies the migrations and `api` is recreated while the old `web` keeps serving pages
  (only its `/api` calls fail, for a few seconds, while `migrate` runs and the new `api`
  starts: ~5 s measured locally). Once `api` is healthy it recreates `web` alone, so the
  public site is down only while `web` restarts (under a second, measured locally; a
  single `up` used to keep it down for ~7 s, through the migration and the API's start).
  Services whose image did not change are not restarted.
- **A deployment succeeds only when `api` and `web` are healthy.** The deployer polls
  their Docker healthchecks for up to 3 minutes each. If `api` never gets healthy, it stops
  before touching `web`, so the previous `web` keeps serving pages; either way it rolls
  back (below) and notifies. The healthchecks run every minute (to keep the idle CPU of a
  shared host low), but every 5 s while a container is starting (`start_period: 2m` +
  `start_interval: 5s`, Docker Engine 25 or later), so the wait above still ends at the
  first successful probe. Once running, a service that breaks is flagged `unhealthy` after
  about 2 minutes (2 failed probes).
- **Rolling back:**
  - *Automatic:* a deployment that does not get healthy puts the `:previous` images back
    (the image each healthy container ran before the deployment started; a failed
    deployment therefore does not overwrite it), in the same two phases, and is not
    retried until `production` moves again.
  - *Fast, by hand:* `deploy.sh rollback` on the server runs the `:previous` images and
    stays there until `production` moves.
  - *Clean:* run the `deploy` workflow by hand with `ref` set to the commit to go back
    to. It points `production` at that commit's images and the server deploys them.
  - Either way the database stays on the newer schema (see expand/contract below).
- **Database copy before migrating:** if a deployment brings an api image whose
  migrations differ from the running one's, the deployer takes a `pg_dump -Fc` first, in
  its state directory on the server (readable by root only), and keeps the last 5 dumps.
  Restore one with `pg_restore --clean --if-exists -d sextante`. It complements the
  nightly encrypted backups (§6); it does not replace them.
- **Changing `docker-compose.prod.yml`.** Production does not read it: copy the change to
  the server's compose file (and update the hash it records) before or right after the
  commit reaches `production`. A new required variable goes into the env file first; until
  then compose refuses the configuration and the deployer does not deploy.
- **Red CI = no deployment.** Production stays on the previous version; fix the
  failure and push again. The manual trigger does not skip the gate either: it only
  deploys commits on `main` that passed `ci` on a push. A main commit whose push run was
  cancelled by a newer push (CI cancels superseded runs) cannot be redeployed by hand;
  deploy a later green commit instead.
- **Additive migrations (expand/contract).** `migrate` runs right before the new API
  starts, and a rollback to the previous image leaves the **previous** code on the
  **new** schema. That is why every migration must be compatible with the previous
  deployment's code:
  - **Expand** (in the same deployment as the code that uses it): create tables,
    columns with a `DEFAULT` or nullable, indexes, `CHECK … NOT VALID`.
  - **Contract** (in a **later** deployment, once no code uses it any more): drop or
    rename columns and tables, switch to `NOT NULL`, `VALIDATE CONSTRAINT`.
  - A rename is always an expand (new column + copy) and, later on, a contract.
  - Never edit a migration already applied in production: add another one.
- **NEVER** run `docker compose ... down -v` in production: it deletes the database.
  Do not change `JWT_SECRET` either unless you want to log everyone out (see below).
- **Rotating secrets.** Rotate the long-lived secrets once a year, and immediately after
  any suspected exposure (a leaked env file, a compromised server, a departed
  collaborator). The general procedure: update the value in the server's env file (§2,
  keep the copy in your password manager in step), then run `deploy.sh force` as root.
  Per secret, and what each rotation breaks:
  - `JWT_SECRET` (`openssl rand -base64 48`): **logs every user
    out**, and invalidates the unsubscribe links in emails already sent (their HMAC key
    is derived from it). OAuth/MCP tokens are random values, not JWTs, so connected apps
    keep working.
  - `POSTGRES_PASSWORD` and `ANALYTICS_DB_PASSWORD` (generate with `openssl rand -hex 24`:
    base64 can contain `/`, which breaks the `DATABASE_URL` the services build from it):
    the Postgres image only reads them when it first creates the volume, so change the
    role's password in the database **first**, then the env file, then `deploy.sh force`.
    Open psql interactively and use `\password`,
    which prompts for the new password and sends it already hashed (so it never appears
    on a command line, in shell history or in `ps`):
    ```bash
    # in the server's compose directory
    docker compose exec postgres psql -U sextante -d sextante
    # sextante=# \password sextante
    docker compose exec analytics-db psql -U umami -d umami
    # umami=# \password umami
    ```
    Between changing it in the database and deploying, the API cannot reconnect, so do it
    in one sitting.
  - `BACKUP_GPG_PASSPHRASE`: only backups taken after the change use the new one. **Keep
    the old passphrase** (in your password manager) until every backup encrypted with it
    has rotated out (`BACKUP_RETENTION_DAYS`, 7 by default), or you cannot restore them.
  - `RCLONE_CONF_BASE64`: re-authorise rclone (§6), revoke the old token in the Google
    account, then update the env file.
  - `RESEND_API_KEY`, `STRIPE_SECRET_KEY`, `OPENFIGI_API_KEY`: create the new key in the
    provider's dashboard, update the env file, `deploy.sh force`, check that login emails, a donation
    checkout and price resolution still work, and only then delete the old key. For
    Stripe, prefer a restricted key (`rk_live_…`) limited to writing Checkout Sessions.
  - `REVALIDATE_TOKEN`: update anything that calls `/api/revalidate` with it.
  - `ANALYTICS_APP_SECRET`: logs you out of the Umami dashboard.
- **Logs:** `docker compose logs -f api web analytics` in the server's compose directory;
  the deployer keeps its own log in its state directory.
- **Backups:** see §6.
