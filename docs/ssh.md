---
description: >-
  SSH in Quadeck: authorized keys, hardening with a lock-out guard, login history and connecting a new device.
---

# SSH

On the **SSH** page you see who can get in to your server and who tried, manage keys and harden logins. Changes need the
[unlock](security.md#unlock), show a preview first and keep the previous file as `.quadeck-bak`.

<img src="screenshot-ssh.png" alt="SSH page: service state and host fingerprints, keys per user with last use, hardening settings, recent logins" width="900">

## Access

State and port of `sshd` (`ssh` on Debian), with start, restart and **Start at boot**. There is deliberately no stop button:
stopping SSH on a headless server locks you out.

Compare the **host key fingerprints** (SHA256, as `ssh-keygen -l` prints them) when a client asks "are you sure you want to
continue connecting?" the first time.

## Keys per user

For root and every user who can log in, the keys in `~/.ssh/authorized_keys`: type, size, comment, fingerprint and last use
(within 30 days).

- **Add**: paste the public key line and press **Check and add …**. Duplicates and DSA keys are refused, RSA keys below 3072
  bits are marked weak. `~/.ssh` and `authorized_keys` get `700`/`600` and the right owner.
- **Remove** a key.
- A key "does not work"? Permission problems that make `sshd` ignore the file (world-writable home, wrong owner) are shown.

Keys with options in front (`from=`, `command=`, …) are shown with them, but cannot be added here.

## Hardening

Set password login, root login (`yes`, `prohibit-password`, `no`) and the allowed users. The page shows the values actually
in effect (`sshd -T`).

Quadeck never edits your `sshd_config`: it writes `/etc/ssh/sshd_config.d/01-quadeck.conf`, so `sshd_config` must include
`sshd_config.d/*.conf`. `sshd -t` checks the result; if it refuses, the change is rolled back, else `sshd` is reloaded.

### Lock-out guard

Quadeck refuses, with the reason, to:

- switch password login off, or remove the last working key while it is off, unless somebody can still log in with a key,
- set allowed users of which none can log in.

"Somebody" means a user who is allowed, is not root if root login is off, has no permission problems and has a key without
options. Only an explicit confirmation forces the change.

## Logins

From the journal: recent successful logins (user, IP, key or password, time) and failed attempts of the last 24 hours, grouped
by IP. A green dot means still **connected**; older logins have a grey one.

## Connect a new device

Copy the ready-made commands with your server's address: `ssh-keygen` for a new key on the client, `ssh-copy-id` to install
it (while password login is on; otherwise add the key above), and `ssh` to connect.

## Without OpenSSH

The page offers an install button and shows the command for your distribution. Afterwards, start it under **Access**.
