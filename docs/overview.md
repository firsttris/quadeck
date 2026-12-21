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

The navigation is grouped into *Services*, *Storage* and *Server*. On a
phone it folds into a menu behind the button at the top left; the bar keeps search, a running job
and the unlock countdown in reach.

**On the home screen.** Quadeck can be added to a phone's or tablet's home screen and then opens
like an app, with its own icon and without the browser's bars: on Android in Chrome's menu
*Install app* (or *Add to home screen*), on an iPhone or iPad in Safari's share menu *Add to Home
Screen*, on a computer with the install icon in the address bar. Chrome offers the install only
over HTTPS, so reach Quadeck through a reverse proxy with a domain ([Installation](installation.md#behind-a-reverse-proxy));
over plain `http://` it becomes a shortcut that opens in the browser. Quadeck still needs the
server: without a connection the app shows the browser's error page.

The sidebar has the pages in four groups; **Ctrl+B** (or the button at the top left) folds it to a
rail of icons for more room, per browser. The bar above every page shows the host and its
connection, the search (**Ctrl+K**), a running job and the unlock.

| Page | Group | Content |
|---|---|---|
| **Start** | | what needs attention, apps, gauges with history and widgets, also from [plugins](plugins.md) |
| **Services** | Operations | every service: containers from Quadlets, system services, scheduled jobs; a page per service with overview, configuration, log and usage |
| **Podman** | Operations | images and volumes, secrets, auto-update and Podman's configuration |
| **Journal** | Operations | *Live*: `journalctl` following, per unit and priority; *Search the system*: the whole journal by time, boot, kernel or logins, unit or program and full text |
| **Disks** | Storage | SMART verdicts, history, self-tests; which folders use the space; mounting disks via `/etc/fstab` |
| **Files** | Storage | file explorer for the data areas |
| **Shares** | Storage | SMB and NFS |
| **Backups** | Storage | restic backups of the server and of clients |
| **Network** | Host | interfaces, devices, ports, firewall, reverse proxy (Caddyfile), speed test |
| **Updates** | Host | updates and installed packages |
| **Hardware** | Host | CPU, memory, GPUs, USB, sensors, PCIe/SATA links, power, boot and restart |
| **Access** | Host | users (accounts, groups, passwords, Samba, keys) and SSH (keys, hardening, logins) |
| **Terminal** | Host | a shell on the server |
| **Settings** | | appearance, notifications, plugins, account |

The UI is in German and English. It follows the browser's language; the switch in *Settings ›
Appearance* (and on the login page) overrides it and is remembered in a cookie. E-mails and push
messages use the language last picked there. The documentation uses the English labels.

**Color themes** in *Settings › Appearance* (also in the command palette, "color theme") change the
accent and the tint of the dark surfaces, per browser: *Quadeck* (teal, the default), *Nord* (frost
blue on slate), *Ocean* (blue on navy), *Amethyst* (violet) and *Copper* (warm orange). Gauges,
charts, buttons, the navigation and the logo follow. Ok, warning and error keep their green, yellow
and red in every theme, and every theme is checked for readable contrast. The terminal stays black.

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
