---
description: >-
  How Quadeck is secured: two separate processes, unlock, login with password or passkey, hardening, data and secrets.
---

# Security

Quadeck controls a server, so its design starts from the question "what can go wrong when the web
app is compromised?" and makes sure the answer is "not much".

## Two processes

| | `quadeck.service` | `quadeck-helper.service` |
|---|---|---|
| what | the web app: HTTP, UI, collectors, database | a root helper with a fixed list of actions |
| user | `quadeck`, an unprivileged system user | root |
| talks to | Podman socket (read), D-Bus (read), journal, `/proc`, `/sys`, config files (read), the helper | systemd, Podman, package managers, the files it edits |
| reachable | TCP port 8484 | Unix socket `/run/quadeck/helper.sock`, `root:quadeck` 0660 |
| sandbox | `ProtectSystem=strict`, `ProtectHome=read-only`, `NoNewPrivileges`, `PrivateTmp`, kernel and cgroup protection, `UMask=0077` | `PrivateTmp`, kernel protection |

The web app reads everything that is readable without root. Everything that changes the server
is a request to the helper over the socket: one fixed route per action (`/unit`, `/jobs/start`,
`/quadlets/write`, `/shares/apply`, …), each with its own validation of names, paths and
contents. There is no "run this command" route. Processes are started with argument arrays, never
through a shell.

A compromised web app can therefore read what you can read in the dashboard and ask the helper
to do what the dashboard can do, and for the latter it needs the unlock.

## Unlock

Every change on the server (start, stop, save, install, delete) is locked until it is unlocked
with the password of a **Linux administrator**: root or a member of `wheel` or `sudo`. The check
happens inside the helper against `/etc/shadow` with the system's `crypt(3)`, so the web app never
sees the password hash, and the unlock token the helper hands out is bound to the session. The
unlock lasts 15 minutes (`QUADECK_UNLOCK_MINUTES`) with a countdown in the top bar; **Lock**
ends it early. A failed unlock is rate-limited like a login.

`QUADECK_UNLOCK=none` switches the unlock off (every logged-in user may change everything);
`QUADECK_UNLOCK=quadeck` uses the Quadeck password instead, which only works when everything runs
as root in one process (installations from before the helper).

### Log of changes

*Settings › Changes* lists what was done on the server through Quadeck: time, the Linux account that unlocked, the
action, what it was done to, and the error if it failed. Unlocks are in it too, also failed ones. The helper
writes the log (`/var/lib/quadeck-helper/changes.jsonl`, root only), so the web app can read it but not
alter it. It holds names only, never contents, passwords or keys. The older half is dropped at 2 MB. What
is typed in the terminal or done outside Quadeck is not in it.

## Login

- One admin password, hashed with argon2id, set on the first start through `/setup` with a token
  that only root and the `quadeck` user can read (`quadeck setup-token`). `quadeck passwd` resets it.
- Passkeys as a second way in, next to the password: *Settings › Account › Manage passkeys* adds one (after
  the admin password once more, so a stolen session cannot plant its own), renames or deletes
  it. A passkey login needs user verification (fingerprint, face or device PIN) and is throttled
  like a password login. WebAuthn only works over HTTPS with a host name (or on `localhost`), so
  set up the [reverse proxy](network.md#reverse-proxy) first, with a certificate the browser trusts
  (with *Local certificate* only once Caddy's local CA is installed on the device). A passkey belongs
  to the host name it was made on.
  `quadeck passwd` removes every passkey together with the password.
- Sessions last 7 days. The cookie is `HttpOnly`, `SameSite=Strict`, `Secure` behind HTTPS; the
  database stores only a hash of the session token.
- After 5 failed attempts a client waits 30 seconds, doubling up to 15 minutes. The client address
  comes from `X-Forwarded-For` only for proxies listed in `QUADECK_TRUSTED_PROXIES`.
- *Settings › Account* changes the password (the current one is asked for, every other session ends, passkeys
  stay) and lists the sessions with browser, address and last use. Each can be ended there, which also takes
  back its unlock.
- Logout ends this session; setting a new password (`quadeck passwd`, then `/setup`) ends every
  session. Open live streams of an ended session close within 15 seconds.

## Encryption on the network

The unlock password is the one of a Linux administrator, so it should not cross the network in the clear.
Quadeck also serves HTTPS, on port 8485 with its own certificate
(see [HTTPS](installation.md#https)); pages that ask for a password over plain HTTP say so and link to it.
A reverse proxy with a trusted certificate does the same without the browser's warning. The web app passes the
unlock password on to the helper: someone who has taken over the web app cannot act without it, but could
read one typed in afterwards.

## Requests

- Every write request must come from Quadeck's own origin and carry the session's CSRF token.
- Dangerous actions (stop, restart, delete, remove packages, overwrite files) ask for a
  confirmation that names what will happen.
- Names and paths are validated at every boundary: unit names against a pattern, Quadlet and unit
  file paths against their directories, file explorer paths against the data areas after resolving
  symlinks, package names against the manager's rules, URLs to `http(s)` only.
- Only Podman API reads from a short allowlist are proxied through the helper; containers are
  acted on by ID.

## What Quadeck writes and where

| What | Where | Safety net |
|---|---|---|
| Quadlet files | `/etc/containers/systemd` | generator dry run, git history in `/var/lib/quadeck-helper/quadlets.git` |
| own units, timers, overrides | `/etc/systemd/system` | `systemd-analyze verify`, history in `/var/lib/quadeck-helper/unit-history` |
| Podman config | `/etc/containers/*.conf`, drop-ins | TOML parse, `.quadeck-bak` |
| Samba | `smb.conf` | `testparm`, `.quadeck-bak`, reload without dropping connections |
| NFS | `/etc/exports`, `/etc/exports.d/quadeck.exports` | `exportfs -ra` with rollback |
| SSH | `/etc/ssh/sshd_config.d/01-quadeck.conf`, `authorized_keys` | `sshd -t` with rollback, lock-out guard |
| accounts | `/etc/passwd`, `/etc/shadow`, `/etc/group` via `useradd`, `usermod`, `chpasswd`, `userdel`; Samba via `smbpasswd` | names, shells and groups checked; passwords only on stdin; lock-out guard for the last administrator |
| mounts | `/etc/fstab` (data disks only; system entries are protected) | device, driver, `findmnt --verify`, systemd generator, test mount, confirmation for boot-critical entries, `.quadeck-bak`, history, rollback |
| packages | the package manager | protected package list, removal preview |
| files | the data areas only | conflicts refused before the job; text files: hash check, written next to the file and renamed over it |
| reverse proxy | the Caddyfile (`QUADECK_CADDYFILE`, a path picked in the UI, the Caddy Quadlet's mount, or `/etc/caddy/Caddyfile`) | admin API `/adapt` or `caddy validate`, history in `/var/lib/quadeck-helper/caddy-history`, reload, restore when the reload fails; Caddy's local root CA is only read (the public certificate, served at `/ca.crt`) |
| boot | systemd-boot entries in `loader/entries`; EFI variables via `bootctl` (default, timeout, one-time entry) | entry check (kernel, files, `root=`), written next to the file and renamed, history in `/var/lib/quadeck-helper/boot-history`; default and running entry never edited in place |
| backups | `quadeck-backup(-check).service`/`.timer` in `/etc/systemd/system`; the plan, password and credentials in `/var/lib/quadeck-helper/backup` | plan checked twice (web app and helper): absolute paths, target not inside a backed-up folder and its parent existing, credentials only the names the target needs and without newlines; an existing repository is never initialised again; the clients' rest-server goes through the Quadlet checks, its `.htpasswd` (bcrypt, mode 600) lives in its data folder; a client's install script comes from a setup link (192 random bits, no login, good for 30 minutes or until the computer it set up has connected; every fetch carries the same freshly renewed access) and never the repository password; with Caddy's local CA the command fetches `/ca.crt` (public, no login) unchecked, compares its SHA-256 with the one in the command before fetching the script with it as the only trusted CA, and the client keeps it for its calls to Quadeck; the client's agent timer only fetches data from Quadeck (a version and tasks from a fixed list), never commands |
| disk standby | `/etc/udev/rules.d/69-quadeck-power.rules` | values from a fixed list, matched by serial (letters, digits, `._-` only), never the system disk or RAID members; history in `/var/lib/quadeck-helper/power-history` |
| package config files | the live file next to a `.pacnew`/`.pacsave`/`.rpmnew`/`.dpkg-dist` | both versions shown before keeping, replacing or merging; `sshd -t`/`testparm` where they apply |

Nothing is written outside these places. Quadeck's own units are read-only in the editor.

## Data and secrets

- `/var/lib/quadeck` (user `quadeck`, 0700): SQLite database with the password hash, sessions,
  layout, overrides, metric history, notification state and channel tokens; the icon cache; the
  setup token.
- `/var/lib/quadeck-helper` (root, 0700): the Quadlet git repository, the history of unit files,
  `/etc/fstab`, boot entries and the Caddyfile (`unit-history`, `fstab-history`, `boot-history`,
  `caddy-history`), `caddy.json` (the Caddyfile path picked in the UI) and `backup/` (0700: the
  restic repository password, the target's credentials, the backup plan and run records).
- `/var/cache/quadeck` (root): the copy of the pacman database for update checks.
- Notification tokens are returned masked by the API and never logged. The backup password is
  shown only after the unlock; the target's credentials never leave the helper.

## Terminal

The [terminal](terminal.md) is off by default. Opening a session needs the unlock; the shell runs as
the account that unlocked (root only through `sudo`); *home network only* refuses public addresses;
sessions end after a time without input and when locking; only the opening login session can use a
session. The journal records who opened a terminal, never what is typed. Read-only mode refuses it.

## Read-only mode

`QUADECK_READONLY=true` refuses every change on the server in the web app before anything reaches
the helper. Dashboard layout, links and overrides stay editable.

## Reporting

If you find a security problem, please report it privately, not as an issue:
[Report a vulnerability](https://github.com/firsttris/quadeck/security/advisories/new). See
[SECURITY.md](https://github.com/firsttris/quadeck/blob/main/SECURITY.md).
