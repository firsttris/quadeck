---
description: >-
  Create and change SMB shares and NFS exports in Quadeck, with checks, backups of the config files and service control.
---

# Shares

Create, change and remove SMB shares and NFS exports on the **Shares** page (**Manage** on the overview's shares card).
Configuration you wrote by hand appears there too and is edited in place.

## SMB (Samba)

**New share** asks for name, path, description, read-only or read/write, allowed users and groups, guest access and whether
it is browseable. The pencil edits (renaming included), the bin removes. Connected clients are shown per share.

Only the share's own `[section]` in `smb.conf` changes. `[global]`, comments, other shares and options the form does not know
(`create mask`, `vfs objects`, `force user`, …) stay as they are. Synonyms (`writable`, `writeable`, `read only`) are
recognised and replaced consistently.

Samba users need their own Samba password: **Set Samba password …** on the [Users](users.md) page, or `smbpasswd -a <name>`.

## NFS

An export has a path and one or more clients (a host, a network such as `192.168.1.0/24`, or `*`), each with:

- access: `ro` / `rw`
- root handling: `root_squash`, `no_root_squash`, `all_squash`
- `sync` / `async` and other options from `exports(5)`; every option is checked against that list

New exports go to `/etc/exports.d/quadeck.exports`; existing ones are changed in the file they came from (`/etc/exports` or
`/etc/exports.d/*.exports`).

## Services

`smb`/`nmb` (`smbd`/`nmbd` on Debian) and `nfs-server`: state, start, stop, restart and enable at boot. Missing packages get
an install button with the command for your distribution.

## What every change does

1. A **diff** of the file, with warnings for guests with write access, `*` with `rw` and `no_root_squash`.
2. The change needs the [unlock](security.md#unlock).
3. The previous file is kept as `.quadeck-bak`.
4. SMB: `testparm` checks the new file, then Samba reloads without dropping open connections.
5. NFS: `exportfs -ra` applies it; if it refuses, the previous file is restored and the error shown.

A path that is not an existing directory is refused, as are system directories: `/`, `/etc`, `/root`, `/boot`, `/proc`,
`/sys`, `/dev`, `/run`, Quadeck's and Podman's data.

## Environment

| Variable | Default |
|---|---|
| `QUADECK_SMB_CONF` | `/etc/samba/smb.conf` |
| `QUADECK_EXPORTS` | `/etc/exports` (plus `/etc/exports.d/*.exports`) |
