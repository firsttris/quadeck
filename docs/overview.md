---
description: >-
  All pages of the Quadeck documentation at a glance, and how Quadeck works on your server.
---

# Quadeck documentation

Quadeck is a dashboard for a Podman home server that runs Quadlets. It runs directly on the host as
two systemd services (an unprivileged web app and a small root helper) and shows containers, units,
disks, shares and the host itself, with the actions you need day to day.
Also as a website with search: **https://firsttris.github.io/quadeck/**

| | |
|---|---|
| [Installation](installation.md) | install script, binaries, commands, environment variables, services, updates, reverse proxy, uninstall |
| [Start page and apps](dashboard.md) | how services are discovered, labels, overrides, manual links, icons, health, layout editing, the widget catalog, metrics history, GPU, command palette |
| [Units and Quadlets](quadlets.md) | units page, actions, journal, Quadlet editor, validation, history, templates, compose import, Podman settings |
| [systemd editor and timers](systemd.md) | unit files and overrides, form and text, verification, history, new units, timers, schedule builder, cron import |
| [Updates and packages](updates.md) | package managers, AUR, reboot hints, jobs, installed packages, removal, container images, boot and reboot (systemd-boot) |
| [Hardware](hardware.md) | CPU, memory slots, GPUs, USB paths, sensors, PCIe and SATA links, warnings |
| [Users](users.md) | accounts, groups, passwords, lock, Samba password, keys, login history, lock-out guard |
| [Disks and files](disks.md) | SMART verdicts and advice, history, self-tests, usage and trend per disk, energy saving, which folders use the space, fstab configurator and its checks, file explorer with two panes and archives, data areas |
| [Backups](backups.md) | restic: the target first, then what and when (folder browser, exclusions), schedule and retention, the password, browsing and restoring; the rest-server as backup target for clients |
| [Shares](shares.md) | SMB shares, NFS exports, services, what is checked, what is never touched |
| [SSH](ssh.md) | keys, hardening, lock-out guard, logins, connecting a new device |
| [Terminal](terminal.md) | shell on the server and in containers in the browser, off by default, home network only, what is logged |
| [Network](network.md) | interfaces, ports, firewall verdicts, routes and DNS, reverse proxy (Caddy), speed test |
| [Notifications](notifications.md) | channels, rules, how spam is avoided, retries |
| [Security](security.md) | the two processes, unlock, authentication with password or passkey, hardening, data and secrets |
| [Development](development.md) | setup with demo data, checks, architecture, tests, releases |

## How Quadeck works, in one minute

- **Two processes.** `quadeck.service` is the web app, running as the system user `quadeck` without
  root. `quadeck-helper.service` is a root helper with a fixed list of actions, reachable only over a
  Unix socket that the `quadeck` group can open. Everything that changes the server goes through the
  helper. See [Security](security.md).
- **Reading is free, writing needs an unlock.** Looking at units, disks, packages or shares works
  right after login. Starting, stopping, saving, installing or deleting anything first asks for the
  password of a Linux administrator (root or a member of `wheel`/`sudo`) and stays unlocked for
  15 minutes.
- **systemd is the truth.** A container that belongs to a Quadlet unit is controlled through
  systemd, never behind its back. Quadeck reads systemd over D-Bus and the journal through the
  `systemd-journal` group.
- **Zero config.** Services, their URLs and icons are discovered from Caddy, Podman and the Quadlet
  files. Labels in the Quadlet file and overrides in the UI only refine what was found.
- **Nothing is deleted silently.** Config files Quadeck edits (`smb.conf`, `exports`, `sshd` drop-ins,
  unit files, Quadlet files, `/etc/fstab`, the Caddyfile, boot entries) are checked with the respective tool before they are written, keep a
  backup or a history, and are rolled back when the tool refuses.

## Which page does what

Quadeck works like a desktop. The **start page** is the desktop itself: your apps and widgets on the
wallpaper. The **dock** at the bottom of every page has Quadeck's own apps; a red number on an icon
counts what needs attention there (failed services, disks with a finding, failed or overdue
backups). An app opens as a window on the desktop, with the wallpaper dimmed and blurred around it;
below 1280 px and on phones it fills the screen between the top bar and the dock. Its header has the
app's sections, and the × leads back to the start page, like the Quadeck logo at the top left.
Pages keep their own addresses, so bookmarks and the browser's back button work as usual.

The bar above every page shows the host and its connection (a click opens *Hardware*), the search
(**Ctrl+K**), a running job, the unlock and the time. On a phone the bar keeps the icons and the
dock has four apps: Files, Services, Disks and Backups. The others (Updates, Network, Terminal,
Settings) are icons on the start page, below your own apps, and can be moved like these; after a folder they go on in its row.

**On the home screen.** Quadeck can be added to a phone's or tablet's home screen and then opens
like an app, with its own icon and without the browser's bars: on Android in Chrome's menu
*Install app* (or *Add to home screen*), on an iPhone or iPad in Safari's share menu *Add to Home
Screen*, on a computer with the install icon in the address bar. Chrome offers the install only
over HTTPS, so reach Quadeck through a reverse proxy with a domain ([Installation](installation.md#behind-a-reverse-proxy));
over plain `http://` it becomes a shortcut that opens in the browser. Quadeck still needs the
server: without a connection the app shows the browser's error page.

| App in the dock | Section | Content |
|---|---|---|
| | **Start** | apps, gauges with history and widgets, also from [plugins](plugins.md) |
| **Files** | Files | file explorer for the data areas |
| | Shares | SMB and NFS |
| **Services** | Services | every service: containers from Quadlets, system services, scheduled jobs; a page per service with overview, configuration, log and usage |
| | Podman | images and volumes, secrets, auto-update and Podman's configuration |
| | Journal | *Live*: `journalctl` following, per unit and priority; *Search the system*: the whole journal by time, boot, kernel or logins, unit or program and full text |
| **Disks** | | SMART verdicts, history, self-tests; which folders use the space; mounting disks via `/etc/fstab` |
| **Backups** | | restic backups of the server and of clients |
| **Updates** | | updates and installed packages |
| **Network** | Network | interfaces, devices, ports, firewall, speed test |
| | Reverse proxy | the domains in the Caddyfile |
| **Terminal** | | a shell on the server |
| **Settings** | General | appearance, plugins, account (password, passkeys, sessions), log of changes |
| | Notifications | what to report, and where to: mail, ntfy, Telegram, webhook … |
| | Access | users (accounts, groups, passwords, Samba, keys) and SSH (keys, hardening, logins) |
| | Hardware | CPU, memory, GPUs, USB, sensors, PCIe/SATA links, power, boot and restart |

The UI is in German and English. It follows the browser's language; the switch in *Settings ›
Appearance* (and on the login page) overrides it and is remembered in a cookie. E-mails and push
messages use the language last picked there. The documentation uses the English labels.

**Color themes** in *Settings › Appearance* (also in the command palette, "color theme") change the
accent and the tint of the surfaces, per browser: *Quadeck* (teal, the default), *Nord* (frost
blue on slate), *Ocean* (blue on navy), *Amethyst* (violet), *Copper* (warm orange) and *Light* (dark text on
white). Gauges,
charts, buttons and the logo follow. Ok, warning and error keep their green, yellow
and red in every theme (darker shades in *Light*), and every theme is checked for readable contrast. The terminal stays black.

**Wallpaper** in *Settings › Appearance*, or in the bar that appears while you customize the start
page: *Harbour* (the default), *Mountains* or *Calm*, which is drawn from the colors of the theme. The
choice is kept per browser; the picture shows blurred behind an open app. **Your own picture** (JPEG,
PNG, WebP and whatever else your browser can show) works too: the browser scales it down to at most
3840 px and removes what the camera wrote into it, such as the place. It is stored on the server, so
your other devices can choose it.

<img src="screenshot-themes.png" alt="The overview in the five color themes: Quadeck, Nord, Ocean, Amethyst and Copper" width="900">

**Motion** is kept short: pages fade in, dialogs open, gauges and bars glide to new values. The
system's *reduce motion* setting turns all of it off; spinners keep turning. There is no setting
of its own.

The login and setup page show the logo brought to life, a container ship being loaded: containers are lowered onto
the deck one after the other, the ship rocks on the waves and the lights on the containers blink
like running services; a wrong password shakes the message. It follows the color theme and stands
still, fully loaded, with *reduce motion*.

In the start page's edit mode
widgets never move by themselves, so dragging and resizing stay precise.
