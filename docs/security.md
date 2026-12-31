---
description: >-
  How Quadeck is secured: two separate processes, unlock, login with password or passkey, hardening, data and secrets.
---

# Security

What protects your server, also if the web app is compromised. To report a vulnerability, see
[Reporting](#reporting).

## Two processes

| | `quadeck.service` | `quadeck-helper.service` |
|---|---|---|
| what | the web app: HTTP, UI, collectors, database | a root helper with a fixed list of actions |
| user | `quadeck`, an unprivileged system user | root |
| talks to | D-Bus (read), journal, `/proc`, `/sys`, config files (read), the helper | Podman socket, systemd, Podman, package managers, the files it edits |
| reachable | TCP port 8484 | Unix socket `/run/quadeck/helper.sock`, `root:quadeck` 0660 |
| sandbox | `ProtectSystem=strict`, `ProtectHome=read-only`, `NoNewPrivileges`, `PrivateTmp`, kernel and cgroup protection, `UMask=0077` | `PrivateTmp`, kernel protection |

Every change goes from the web app to the helper over the socket:

- one fixed route per action (`/unit`, `/jobs/start`, `/quadlets/write`, `/shares/apply`, …), each
  validating names, paths and contents;
- no "run this command" route, and processes are started with argument arrays, never through a shell.

A compromised web app can therefore read what the dashboard shows and ask the helper for what the
dashboard can do; for changes it still needs the unlock. The exception is an open
[terminal](terminal.md): it can read and type into one, also after that unlock has run out.

## Unlock

Every change on the server (start, stop, save, install, delete) needs an unlock with the password of
a **Linux administrator** (root or a member of `wheel`, `sudo` or `admin`).

- The helper checks it against `/etc/shadow` with the system's `crypt(3)`, so the web app never sees
  the password hash. The unlock token is bound to your session.
- It lasts 15 minutes (`QUADECK_UNLOCK_MINUTES`), with a countdown in the top bar; **Lock** ends it
  early.
- Failed attempts are rate-limited like a login.

`QUADECK_UNLOCK=none` switches the unlock off: every logged-in user may change everything.
`QUADECK_UNLOCK=quadeck` uses the Quadeck password instead, which only works when everything runs as
root in one process.

### Log of changes

*Settings › Changes* lists every change made on the server through Quadeck, and every unlock, also failed ones:
time, the Linux account that unlocked, action, target and error.

- Only names are logged, never contents, passwords or keys.
- The helper writes `/var/lib/quadeck-helper/changes.jsonl` (root only), so the web app can read the
  log but not alter it. The older half is dropped at 2 MB.
- What you type in the terminal or do outside Quadeck is not in it.

## Login

### Password

- One admin password, hashed with argon2id, set on the first start through `/setup` with a token
  that only root and the `quadeck` user can read (`quadeck setup-token`).
- *Settings › Account* changes it: you need the current one, every other session ends, passkeys
  stay.
- `quadeck passwd` resets it, removes every passkey and ends every session.

### Passkeys

*Settings › Account › Manage passkeys* adds, renames or deletes passkeys, a second way in next to the
password.

- Adding one asks for the admin password again, so a stolen session cannot plant its own.
- A passkey login needs user verification (fingerprint, face or device PIN) and is throttled like a
  password login.
- It needs HTTPS with a host name (or `localhost`): set up the
  [reverse proxy](network.md#reverse-proxy) first, with a certificate the browser trusts (with
  *Local certificate* only once Caddy's local CA is installed on the device).
- A passkey belongs to the host name it was made on.

### Sessions and failed attempts

- Sessions last 7 days. The cookie is `HttpOnly`, `SameSite=Strict`, `Secure` behind HTTPS; the
  database stores only a hash of the session token.
- *Settings › Account* lists the sessions with browser, address and last use. Ending one, or logging
  out, also takes back its unlock. Open live streams of an ended session close within 15 seconds, a
  [terminal](terminal.md#sessions) within a minute.
- After 5 failed attempts a client waits 30 seconds, doubling up to 15 minutes. The client address
  comes from `X-Forwarded-For` only for proxies in `QUADECK_TRUSTED_PROXIES` (default: this machine).

## Encryption on the network

The unlock password is a Linux administrator's, so it should not cross the network in the clear.

- Quadeck also serves HTTPS on port 8485 with its own certificate (see
  [HTTPS](installation.md#https)). Pages that ask for a password over plain HTTP say so and link to it.
- A reverse proxy with a trusted certificate does the same without the browser's warning.

The web app passes the unlock password on to the helper, so someone who has taken over the web app
could read one typed in afterwards.

## Requests

- Every write request of a logged-in session must come from Quadeck's own origin and carry the
  session's CSRF token.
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
| AUR updates | `/etc/sudoers.d/zz-quadeck-aur`: the build user may run `pacman` without a password | only while the update runs |
| files | the data areas only | conflicts refused before the job; text files: hash check, written next to the file and renamed over it |
| reverse proxy | the Caddyfile (`QUADECK_CADDYFILE`, a path picked in the UI, the Caddy Quadlet's mount, or `/etc/caddy/Caddyfile`) | admin API `/adapt` or `caddy validate`, history in `/var/lib/quadeck-helper/caddy-history`, reload, restore when the reload fails; Caddy's local root CA is only read (the public certificate, served at `/ca.crt`) |
| boot | systemd-boot entries in `loader/entries`; EFI variables via `bootctl` (default, timeout, one-time entry) | entry check (kernel, files, `root=`), written next to the file and renamed, history in `/var/lib/quadeck-helper/boot-history`; default and running entry never edited in place |
| backups | `quadeck-backup(-check).service`/`.timer` in `/etc/systemd/system`; the plan, password and credentials in `/var/lib/quadeck-helper/backup` | see [Backups](#backups) |
| disk standby | `/etc/udev/rules.d/69-quadeck-power.rules` | values from a fixed list, matched by serial (letters, digits, `._-` only), never the system disk or RAID members; history in `/var/lib/quadeck-helper/power-history` |
| package config files | the live file next to a `.pacnew`/`.pacsave`/`.rpmnew`/`.dpkg-dist` | both versions shown before keeping, replacing or merging; `sshd -t`/`testparm` where they apply |
| Quadeck updates | its binary and its two unit files | download checked against `SHA256SUMS`; the previous version comes back if the new one does not answer; hand-edited units stay |

Quadeck's own units are read-only in the editor.

### Backups

- The web app and the helper both check the plan (paths, target, credentials). An existing
  repository is never initialised again.
- The clients' rest-server goes through the Quadlet checks; its `.htpasswd` (bcrypt, mode 600) lives
  in its data folder.
- A [connected computer](backups.md#connecting-a-computer) gets its install script from a setup link
  without login: 192 random bits, good for 30 minutes or until the computer has connected, never
  containing the repository password.
- With Caddy's local CA, the command checks the certificate's fingerprint before it runs anything.
- The client's agent timer only fetches data from Quadeck (a version and tasks from a fixed list),
  never commands.

## Data and secrets

| Folder | Content |
|---|---|
| `/var/lib/quadeck` (user `quadeck`, 0700) | SQLite database (password hash, sessions, layout, overrides, metric history, notification state and channel tokens), icon cache, setup token |
| `/var/lib/quadeck-helper` (root, 0700) | the histories from the table above, `caddy.json` (the Caddyfile path picked in the UI), and `backup/` (0700: restic repository password, the target's credentials, backup plan, run records) |
| `/var/cache/quadeck` (root) | copy of the pacman database for update checks |

Notification tokens are returned masked by the API and never logged. The backup password is shown
only after the unlock; the target's credentials never leave the helper.

## Terminal

The [terminal](terminal.md) is off by default and needs the unlock; read-only mode refuses it. Who
the shell runs as, who can reach it and what is logged is described there.

## Read-only mode

`QUADECK_READONLY=true` refuses every change on the server in the web app before anything reaches the
helper. Dashboard layout, links and overrides stay editable.

## Reporting

Report a security problem privately, not as an issue:
[Report a vulnerability](https://github.com/firsttris/quadeck/security/advisories/new). See
[SECURITY.md](https://github.com/firsttris/quadeck/blob/main/SECURITY.md).
