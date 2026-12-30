---
description: >-
  Back up your server and your other Linux computers with restic in Quadeck: targets, schedule, retention, restore and notifications.
---

# Backups

The **Backups** page (in the dock) backs up your server with [restic](https://restic.net): encrypted, deduplicated, on a
schedule, with snapshots you can browse and restore. It can also take the backups of your
[other computers](#backup-target-for-clients). Without restic the page offers to install it.

## Setting up

1. **Set up backup …** asks only where the backups go. **Set up** creates the repository there (`restic init`) or opens the
   existing one.
2. Nothing is backed up yet: the page says *Target set up – nothing chosen to back up yet* (not active). **Choose** (or, for
   an agent, `quadeck backup plan set -f plan.json`) adds the folders.
3. **Save**. With the first folders, the first backup can start right away (*Start the first backup right away*, on by
   default).

An existing repository is opened, never replaced: if it cannot be opened (a wrong password, for example), saving stops with
restic's message.

**Choose** and, later, **Edit plan …** open the plan with three tabs: **Where**, **What** and **When**.

### Where

A file system (second disk, USB disk, NAS mount), SFTP (NAS or another server), S3 or compatible (MinIO, Wasabi …),
Backblaze B2 or a restic REST server.

- **File system**: a folder browser shows the disk and its free space, and warns when backed-up folders are on the same disk.
  The parent folder must exist; the last part is created. If the disk is not mounted, nothing is created on the system disk
  by mistake.
- **SFTP** runs as root: root needs an SSH key without passphrase for the target (`ssh-copy-id` as root).
- **Credentials** (`AWS_ACCESS_KEY_ID`/`AWS_SECRET_ACCESS_KEY`, `B2_ACCOUNT_ID`/`B2_ACCOUNT_KEY`,
  `RESTIC_REST_USERNAME`/`RESTIC_REST_PASSWORD`) are stored in a file only root can read and never sent back to the browser.
  An empty field keeps the stored value.

### What

- **Choose folder …** adds any folder of the server (hidden folders on request).
- One button adds Quadeck's own data while no chosen folder holds it: `/var/lib/quadeck` (start page, settings, login) and
  `/var/lib/quadeck-helper` (earlier versions of files, log of changes).
- A folder inside a local target (or the target itself) cannot be backed up. A folder that holds the target is fine: the
  target is left out automatically.
- **Exclusions**: caches (folders marked with `CACHEDIR.TAG`), temporary files, logs (off by default), folders containing a
  `.nobackup` file, **Exclude a folder …**, your own restic patterns and a size limit per file.
- **Measure size** shows the size per folder and how much the excluded folders save.

### When

- **When to back up**: daily (default, at 02:00), every 6 hours or weekly (Sundays), at your time. A run missed while the
  server was off follows after booting.
- **How long to keep**: after every backup `restic forget --prune` removes old snapshots (only those tagged `quadeck`). A
  timeline shows which stay.

  | Choice | Keeps |
  |---|---|
  | *1 week* | 7 daily |
  | *1 year* (default) | 7 daily, 4 weekly, 12 monthly |
  | *1 year, then yearly* | the same, plus 10 yearly |
  | *own values* | what you set |

- A repository check (`restic check`, reading 5 % of the data) runs monthly; the result shows under *Recent runs*.

<img src="screenshot-backup-wizard.png" alt="The backup plan on When: the schedule with the next run, and apart from it how long to keep, with presets, a timeline of the snapshots that stay and how far back they reach" width="760">

Containers are not stopped during the backup. An older plan (or one set with the CLI) can still list units to stop: they are
stopped for the backup and for an in-place restore. The page shows them; saving the plan there clears them.

## The repository password

Quadeck generates it at setup and stores it readable only for root. **Show password …** displays it after the unlock, to
copy or download.

> [!WARNING]
> Keep the password somewhere other than this server, in a password manager or on paper. With password and target, restic
> opens the backups on any computer. Without the password, they cannot be read at all.

The page reminds you until you confirm **Stored safely**.

To read the repository on another machine:

```bash
export RESTIC_REPOSITORY=/mnt/backup/restic   # or sftp:…, s3:…, b2:…, rest:…
restic snapshots          # asks for the password
restic restore latest --target /tmp/restore --include /srv/immich/upload
```

## Status and runs

- **Status**: last backup with result, duration and new data; next run; repository size and snapshot count; target with free
  space.
- **Back up now** and **Check repository** start right away.
- **Recent runs**: a bar per backup for the new data, each run's duration, and the messages of runs with warnings (files that
  could not be read).
- **Snapshots**: files, new and total data per snapshot, read after every run; **Read again** reads them now.

## Browsing and restoring

**Browse** opens a snapshot like a file browser:

- Each entry is compared with the server today: **deleted**, **changed** or unchanged.
- Download a single file, or a folder as a zip. Downloads need the unlock, because a backup holds files only root may read.
- **Restore …** runs as a job with live output, to one of two places:
  - **Into a new folder** (default `/srv/restore/<date>`): the files land there with their full path.
  - **In place**: overwrites today's files with the snapshot's. It asks first, stops the containers whose folders are
    restored and the units the plan lists, and starts them again afterwards.

## How it runs

The units `quadeck-backup.service` (`quadeck backup run`) and `quadeck-backup-check.service` (`quadeck backup check`), each
with a `.timer`, live in `/etc/systemd/system` and show on the units page. Their output is in the journal. A plan without
folders has no units.

**Switch backups off** removes the schedule and the plan. The repository with all snapshots, the password and the
credentials stay: set up the same target again to continue with it.

<details>
<summary>Where Quadeck keeps its files</summary>

`/var/lib/quadeck-helper/backup/` (mode 700) holds `plan.json`, `password`, `env` (credentials), the exclude file, the run
records and restic's cache. Set `QUADECK_BACKUP_DIR` to move it.

</details>

## From the command line (and for agents)

`quadeck backup …` does on the server, as root, what the page does. Every command takes `--json`.

```bash
sudo quadeck backup status                 # plan, last runs, next run, repository ("active": false: target only)
sudo quadeck backup suggest                # folders from the Quadlets, with the reason when not suggested
sudo quadeck backup dirs /srv              # sub-folders, the disk and its free space
sudo quadeck backup sizes /srv/app --exclude /srv/app/cache
sudo quadeck backup plan draft > plan.json # the folders the Quadlets suggest, at the current target, to edit
sudo quadeck backup plan set -f plan.json --dry-run   # what changes, sizes, warnings; saves nothing
sudo quadeck backup plan set -f plan.json  # save: opens or creates the repository, writes the timer
sudo quadeck backup run                    # back up now
sudo quadeck backup clients                # the clients: plan, online, waiting
sudo quadeck backup client plan set laptop -f laptop.json [--dry-run]
```

For an AI agent, `quadeck backup guide` prints the steps. `quadeck backup skill install` writes them as a skill for Claude
Code (`~/.claude/skills/quadeck-server-backup/SKILL.md`, no root needed).

**Plans**

- Same JSON as on the page, checked the same way; `plan show --json` prints the current one.
- Up to 50 folders; a Podman volume can be given as `volume:<name>`.
- Without `passwordSaved` the current confirmation is kept.
- Empty `paths` sets up only the target, no timer; `status` then says *Target set up, no folders yet*.
- S3, B2 and REST credentials come from a file with `--secrets <file>` (`KEY=value` lines), never from the command line;
  left out, the stored ones stay.

**Output**

- `--dry-run` lists changes (`+` added, `-` removed, `~` changed), folder sizes, the excluded share and the target's disk,
  and warns when data and target share a disk.
- Exit codes: 0 done, 1 failed, 2 usage error or a plan that fails the checks. With `--json` an error is
  `{ "error": "…" }`.

## Backup target for clients

The **Clients** tab makes the server the backup target for your other computers: one
[restic rest-server](https://github.com/restic/rest-server) for all, each computer with its own repository and access.

**Set up backup target …** asks for:

| Setting | What it is |
|---|---|
| **Data folder** | One folder per client below it; default `/srv/backups`. The parent folder must exist. |
| **Port** | The rest-server is published on it; default 8000. |
| **Address for the clients** | What the computers use, e.g. `http://nas.lan:8000`. |
| **Append only** | Optional: clients can add snapshots but not delete them, so an infected computer cannot destroy its backups. Old snapshots then stay. |

> [!WARNING]
> Over plain HTTP the access password crosses your network unencrypted (the backups are always encrypted). For HTTPS, add a
> domain in the [reverse proxy](network.md#reverse-proxy) pointing at `localhost:<port>` and enter it as the address.

Quadeck writes `quadeck-rest-server.container` (image `restic/rest-server`, `--private-repos`), checked and kept in the
history like any Quadlet, and starts it.

### Connecting a computer

A computer is **connected first and planned afterwards**.

1. **+ Add client** asks only for a name: lower-case letters, digits and hyphens. The backups land in `<data folder>/<name>`.
2. **Create** shows a one-liner and three steps: open a terminal as the normal user, paste the command, choose the repository
   password.

   ```bash
   curl -fsSL http://nas.lan:8484/api/backup/script/<setup link> | sh
   ```

3. The dialog notices within seconds when the computer has run it. Then **Set plan**.

About the setup link:

- Good for **30 minutes** or **until the computer has connected**. It needs no login: the link itself (192 random bits) is
  the authorisation.
- Until then you can fetch it again, to review it first or re-run a script that stopped half-way (restic missing, server not
  reachable).
- Expired or used up? **Show command** in the row menu makes a new one.
- **Review first** shows the same as download, check, run.

#### HTTPS with Caddy's local CA

If you have Quadeck open over `https://` with a certificate from Caddy's own CA (`tls internal`, `local_certs`, or a local
name such as `localhost`, an IP, `.local`, `.internal`, `.home.arpa`), the computer usually does not trust it yet. The
command then brings the CA along:

```bash
curl -fsSLk https://quadeck.lan/ca.crt -o /tmp/quadeck-ca.crt && echo "<sha256>  /tmp/quadeck-ca.crt" | sha256sum -c && curl -fsSL --cacert /tmp/quadeck-ca.crt https://quadeck.lan/api/backup/script/<setup link> | sh
```

<details>
<summary>Why this is safe, and what to do when it fails</summary>

- The CA is fetched without checking (`-k`), but `sha256sum -c` compares it with the fingerprint in the command, which came
  over your browser's verified connection. Only then is the script fetched, trusting only that CA.
- The command works in `sh`, `bash` and `fish`. **Review first** also shows the CA's fingerprint as your browser shows it in
  the certificate details.
- `/ca.crt` serves Caddy's root certificate without a login (it is public). Quadeck reads it from the Caddy Quadlet's `/data`
  volume (mapped with `Volume=`) or from `/var/lib/caddy/.local/share/caddy/…` for the distribution package. Without one it
  answers 404.
- The computer keeps the CA in `~/.config/quadeck-backup/ca.crt` and uses it for Quadeck, and for restic (`RESTIC_CACERT`)
  when the repository is served with it too.
- Over `http://` or with a public certificate (Let's Encrypt …) you get the short command. If Caddy's CA changes,
  `quadeck-backup` says so: run the command from **Show command** again.

</details>

#### What the script does

Run it as the normal user, not root. It is POSIX `sh` and:

1. checks for restic and systemd; if restic is missing it names the install command (`brew install restic`,
   `rpm-ostree install restic` or your package manager),
2. writes `~/.config/quadeck-backup/` (mode 700) with the access, folders and exclusions. Every new link renews the access,
   so only the newest one works,
3. asks **once** for the repository password and keeps it in `~/.config/quadeck-backup/password`. It never leaves the
   computer,
4. connects (gives up after 30 seconds, with the reason) and creates the repository on the first run (`restic init`),
5. installs `~/.local/bin/quadeck-backup` and two user timers: `quadeck-backup` for the backups and `quadeck-backup-agent`,
   which asks Quadeck every 10 minutes (a backup missed while the computer was off is caught up),
6. tells Quadeck it is set up and sends the folder list in the background.

> [!WARNING]
> Keep the repository password in your password manager: without it nobody can read the backups, not even the server.

Without a plan nothing is backed up yet. If the user's timers only run while logged in, the script suggests
`sudo loginctl enable-linger <user>`.

### The client's plan

A row says **Connected – no plan yet** until you choose one:

- **Set plan**: the editor, starting from the recommended plan.
- **Use the recommended plan**: Documents and Pictures weekly, with the default exclusions and retention, in one click.
- Agents: `quadeck backup client plan set <name> -f plan.json` on the server, `quadeck-backup plan set` on the computer.

**Edit …** in the row menu opens the editor again.

**What**

- Quick choices: Documents, Pictures, Music, Videos, Desktop, `~/.ssh`, `~/.config`, the whole home; or any other folder
  (`~` is the home of the user who ran the script, or an absolute path). Standard folders are found in German or English
  (`~/Dokumente`, `~/Documents`) or where `xdg-user-dirs` put them.
- **Choose a folder …** browses the computer's folders with size and kind (caches, development, Steam, git project …), once
  the computer has sent its list.
- Exclusion presets: caches, trash, development folders (`node_modules`, `.venv`, `target` …), temporary files, downloads, VM
  images, Steam, folders with `.nobackup`. All but downloads are on by default. **Leave out** appears for what a preset would
  skip in your folders.
- Own rules: folder or file, file type (`*.mkv`) or pattern (`**/build`). A rule that would leave out everything (`/`, `~`,
  `*` …) is refused. Optional size limit per file.

**When**

- Hourly, every 6 hours, daily or weekly.
- How long to keep: the same presets as for the server.
- A warning after N days without a backup (3 for a new client).
- **active**: off pauses the backup timer on the computer.

<img src="screenshot-client-wizard.png" alt="The client plan: the standard folders as a quick choice, the presets and own exclusions with their kind" width="760">

After **Save** the computer takes the plan within about 10 minutes, or before its next backup: the row says **waiting**,
then **arrived ✓**, and who changed it last. No need to run the command again.

On the client:

| Command | Does |
|---|---|
| `quadeck-backup now` | back up right now |
| `quadeck-backup check [--files]` | dry run: size with and without exclusions and the next upload; `--files` lists the files |
| `quadeck-backup status` | the last backups and the next run |
| `quadeck-backup scan [--json]` | send the folder list to Quadeck now (also once a day after a backup) |
| `quadeck-backup sync` | fetch new settings now (also before every backup) |
| `quadeck-backup poll` | ask for a new plan or task (what `quadeck-backup-agent.timer` does) |
| `quadeck-backup plan show` / `plan set -f <plan.json>` | the plan as JSON (`plan` is null without one) / set a new one |
| `quadeck-backup check --plan <draft.json> [--json]` | dry run for a draft plan, without saving it |
| `quadeck-backup guide [--skill]` | the steps for an AI agent |
| `quadeck-backup skill install` | the same as a skill for Claude Code (`~/.claude/skills/quadeck-backup`) |
| `quadeck-backup mount [dir]` | the backups as folders, under `~/Backup` by default (needs FUSE) |
| `quadeck-backup restore <path> [dir]` | restore from the latest backup, into `~/restore` by default |
| `quadeck-backup uninstall` | remove both timers and the command (settings and password stay) |

On an append-only target the clients skip `forget`; old snapshots stay.

### Managing clients

The table shows per computer: online or last seen, waiting tasks, last backup (no password needed), size, number of
snapshots, warning days and the plan. **Measure sizes** updates the sizes.

| Row menu | Does |
|---|---|
| **Back up now**, **Refresh folder list** | tasks the computer takes within about 10 minutes |
| **Edit …** | the plan and its warning |
| **Show command** | a new setup link, to connect the computer (again) |
| **Renew access** | a new access password, shown once; the old one stops working |
| **Disable** / **Enable** | removes the access but keeps the repository / brings the same access back |
| **Delete …** | removes the access; optionally deletes the client's backups too, which cannot be undone |

**Switch off** deletes the Quadlet and stops the rest-server. Repositories and clients stay, so setting it up again brings
everything back.

### With an AI agent on the computer

Connect the computer without a plan, then let an agent (Claude Code, for example) work it out with you. It needs no access to
the server: `quadeck-backup guide` tells it to look at the folders, try a draft with `check --plan`, talk it over with you and
then `plan set`. After `quadeck-backup skill install`, Claude Code finds these steps by itself.

### By hand

For a computer you set up yourself (Windows, macOS, [Backrest](https://github.com/garethgeorge/backrest)), **Renew access**
shows the access password **once**, with the repository address and the restic commands.

- `restic init` asks for the **repository password**. It stays on the client: without it nobody can read the backups.
- Each user is confined to its own folder (`--private-repos`); the access is stored as a bcrypt hash in `.htpasswd` in the
  data folder.

### How the client talks to Quadeck

The computer only asks; Quadeck never sends commands, only data, which the client checks line by line.

<details>
<summary>What is exchanged</summary>

- **Token**: every setup link carries a new one for this computer (Quadeck keeps only its SHA-256). `quadeck-backup` uses it
  with `<Quadeck>/api/backup/agent/<name>`, at the address your browser used.
- **Every 10 minutes** (and after being off) it asks for a new plan and for tasks. The backup timer does not depend on this:
  backups run on schedule when Quadeck is unreachable.
- **Settings**: a wrong or cut-off answer changes nothing; the backup runs with the last settings.
- **Folder list**: names and sizes from your home (four levels deep, plus markers such as `.git`), never file contents.
- **Runs**: each backup's result. The table shows failed runs and warnings.
- **A plan from the computer** (`quadeck-backup plan set`) changes folders, exclusions and schedule. How long backups stay is
  Quadeck's alone, so a computer cannot shorten its own history. The table shows **changed on the device**.
- **Online** means seen within 25 minutes, else the table says when it was last seen, or **never connected**. A disabled
  client or a wrong token is refused.

</details>

## Notifications

The rule **Backup failed or too old** (on by default) reports a failed last server backup, no successful one for a number of
days (2 by default), and a client that has not backed up for its warning days. See [Notifications](notifications.md).
