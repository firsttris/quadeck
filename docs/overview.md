---
description: >-
  All pages of the Quadeck documentation at a glance, and how Quadeck works on your server.
---

# Quadeck documentation

Manage a Podman home server in the browser. Start with [Installation](installation.md), or pick what you need.
Also as a website with search: **<https://firsttris.github.io/quadeck/>**

| | |
|---|---|
| [Installation](installation.md) | requirements, install script, settings, updating, uninstall |
| [Start page and apps](dashboard.md) | desktop and dock, app tiles, widgets, themes, command palette |
| [Plugins](plugins.md) | your own widgets on the start page |
| [Units and Quadlets](quadlets.md) | services, journal, Quadlet editor, compose import, Podman |
| [systemd editor and timers](systemd.md) | edit units, schedule jobs, import cron |
| [Updates and packages](updates.md) | packages, AUR, container images, boot and reboot |
| [Disks and files](disks.md) | SMART, standby, disk space, fstab, file explorer |
| [Backups](backups.md) | restic backups and restore, also for your other computers |
| [Shares](shares.md) | SMB shares and NFS exports |
| [Hardware](hardware.md) | CPU, memory, GPUs, sensors, links, power |
| [Users](users.md) | accounts, groups, passwords, keys |
| [SSH](ssh.md) | keys, hardening, logins |
| [Terminal](terminal.md) | a shell on the server and in containers, off by default |
| [Network](network.md) | interfaces, devices, ports, firewall, reverse proxy, speed test |
| [Notifications](notifications.md) | mail, ntfy, Telegram and more when something fails |
| [Security](security.md) | unlock, login, hardening, what is stored where |
| [Development](development.md) | setup with demo data, architecture, tests, releases |

## How Quadeck works, in one minute

- **Two processes.** The web app runs without root. A small root helper with a fixed list of actions makes every change
  to the server ([Security](security.md)).
- **Reading is free, changing needs an unlock.** The password of a Linux administrator (root, `wheel`, `sudo` or `admin`)
  unlocks for 15 minutes.
- **systemd is the truth.** Containers from Quadlet units are controlled through systemd.
- **Zero config.** Apps, their addresses and icons are found through Caddy, Podman and the Quadlet files.
- **Your config files stay safe.** What Quadeck edits is checked first and keeps a backup or a history.
