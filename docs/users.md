---
description: >-
  Manage the Linux accounts of your server in Quadeck: groups, passwords, locking, Samba passwords, keys and logins.
---

# Users

**Users** manages the accounts that log in to your server over SSH or at the console (not Quadeck's own login): create,
lock and delete them, and set their groups, passwords and keys. Every change needs the [unlock](security.md#unlock).

## The list

Root and regular users (uid 1000 and up), with full name, administrator, locked or
not, and last login. System accounts such as `http` or `quadeck` are left alone.

## An account

- **Full name**, **Shell** (from `/etc/shells`).
- **Administrator**: may [unlock](security.md#unlock) Quadeck. Switching it on adds the account to `wheel`, or to `sudo`
  where there is no `wheel`, the group that usually allows sudo too. Switching it off removes it from `wheel`, `sudo` and `admin`; if one of
  them is the primary group, change that first (`usermod -g`). Quadeck never adds anyone to `admin`.
- **Groups**, each with what it gives: `video` and `render` for hardware transcoding, `systemd-journal` to read all logs,
  `storage`, serial devices for Zigbee sticks (`uucp`/`dialout`), `libvirt`, and your own groups (gid 1000 and up, such as a
  `family` group for shared folders). Personal groups (named like a user) and the administrator groups are not offered. New groups apply from the next login.
- **Login**: whether a password is set and how many SSH keys there are; **Set password** (at least 8 characters), **Lock** / **Unlock**. Locking puts `!` before the password and
  expires the account (`usermod -L -e 1`), so neither password nor SSH key gets in. Running sessions continue.
- **Samba** (if installed): SMB shares need a separate password, **Set Samba password** (`smbpasswd -a`). Without it a user
  reaches shares only as a guest.
- **SSH keys**: add and remove the account's `authorized_keys`, as on the [SSH page](ssh.md).
- **Login history**: start, end, terminal and address; a green dot means still logged in.
- **Delete account** (`userdel`), optionally with the home directory; the Samba user goes too. An account that is logged in or
  runs processes cannot be deleted.

## New user

1. Enter a name (lowercase letters, digits, `-` and `_`) and full name, and choose whether it is an administrator.
2. Choose a password, or **SSH key only**: no password login, but the account is not locked (password `*`), so a key works.
3. Pick shell and groups. `useradd -m` creates the home directory; if setting the password fails, the account is removed
   again.
4. For **SSH key only**, add the key in the account's details.

## Safety

- Passwords go to `chpasswd` and `smbpasswd` on stdin, never on a command line (where `ps` could show them). Quadeck does not
  store or log them.
- **Lock-out guard**: locking, deleting or demoting the last administrator (or root) with a password and an unlocked account
  is refused. Without one, Quadeck could not be unlocked and sudo would not work. The same goes for the last one in `wheel`
  or `sudo` (or root), as `admin` alone may not give sudo.
- root cannot be deleted.
