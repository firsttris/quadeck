<div align="center">

<h1>Run your home server, not a platform.</h1>

<img src="docs/screenshot-dashboard.png" alt="Quadeck start page: the apps discovered from Caddy and Quadlets on the wallpaper, gauges for CPU, RAM, temperature and network with history, the Updates and Backups widgets, the dock with Quadeck's own apps" width="900">

**Self-hosted web UI for Podman Quadlets and systemd: the dashboard and server console for your home server.**

Containers, Quadlets, systemd, updates, disks, backups, shares, users, network and reverse proxy in one place.
One binary on the host, on the distribution you already run. No container, no socket mounts, nothing to configure.

[![CI](https://github.com/firsttris/quadeck/actions/workflows/ci.yml/badge.svg)](https://github.com/firsttris/quadeck/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/firsttris/quadeck?logo=github&label=release)](https://github.com/firsttris/quadeck/releases/latest)
[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue)](LICENSE)
[![Docs](https://img.shields.io/badge/docs-firsttris.github.io%2Fquadeck-4f46e5?logo=zensical&logoColor=white)](https://firsttris.github.io/quadeck/)
[![Platforms](https://img.shields.io/badge/platform-x64%20%7C%20arm64%20%7C%20musl-lightgrey)](https://github.com/firsttris/quadeck/releases/latest)
[![Podman](https://img.shields.io/badge/Podman-Quadlets-892ca0?logo=podman&logoColor=white)](https://docs.podman.io/en/latest/markdown/podman-systemd.unit.5.html)

[Why?](#why-quadeck) •
[Features](#features) •
[Quick start](#quick-start) •
[FAQ](#faq) •
[Documentation](https://firsttris.github.io/quadeck/) •
[Development](#development)

🖼️ **[Tour in pictures](https://firsttris.github.io/quadeck/)**: services, Quadlet editor, updates, disks, backups and more, without installing anything

🤖 **Let an agent set it up**: give Claude Code or another coding agent this repository and SSH access to your server, see [Quick start](#quick-start)

<sub>Deutsch: Quadeck ist die Weboberfläche für Podman-Quadlets und systemd auf deinem Heimserver: Container, Updates, Festplatten, Backups, Freigaben und Netzwerk an einem Ort. Die Oberfläche und die Benachrichtigungen gibt es auf Deutsch und Englisch, die [Dokumentation](https://firsttris.github.io/quadeck/) auf Englisch.</sub>

</div>

> [!WARNING]
> **Made for your LAN.** Quadeck controls your server. Do not expose it to the internet without a VPN or a reverse
> proxy with its own authentication in front of it, see
> [Behind a reverse proxy](https://firsttris.github.io/quadeck/installation.html#behind-a-reverse-proxy).

## Why Quadeck?

**Your server stays plain Linux.** 🐧

Podman Quadlets are the clean way to run containers on a home server: plain files, started and supervised by
systemd. What they lack is a face. Quadeck is that face, plus the rest of the server around it, without an app store,
a container platform or a second source of truth.

**For whom?** Anyone running one home server, homelab box or NAS with Podman on a regular distribution: Arch, Fedora,
Debian, Ubuntu, openSUSE and more, on x64 or a 64-bit Raspberry Pi. Not for clusters.

- **Quadlets with a face**: start, stop, edit and watch your containers and units; every Quadlet change is checked by
  Podman's own generator before it is saved
- **The whole server in one place**: disks and SMART, updates, backups, users, Samba/NFS, SSH, network and reverse proxy
- **Plain Linux underneath**: changes go into the usual units and config files, so you can leave at any time and
  nothing breaks
- **Safe by design**: an unprivileged web app and a small root helper with a fixed list of actions; every change needs
  the unlock with a Linux administrator password, see [Security](https://firsttris.github.io/quadeck/security.html)

## Features

One line per area; the details are on the linked page of the [documentation](https://firsttris.github.io/quadeck/).

| Area | What Quadeck does |
|---|---|
| 📊 [Start page](https://firsttris.github.io/quadeck/dashboard.html) | Your apps as icons with health checks, and widgets: CPU, RAM, temperature, network, GPU and power with history, updates, backups, single disks, the busiest containers, LAN devices with Wake-on-LAN, speed test, SSH logins, notes, link groups and your own widgets from [plugins](https://firsttris.github.io/quadeck/plugins.html) |
| 📦 [Services and Quadlets](https://firsttris.github.io/quadeck/quadlets.html) | One list of everything systemd runs, a page per service with configuration, log and usage, CPU and RAM per container over 30 days, healthcheck units under their container's name, a Quadlet editor (form or text) checked by the real generator, templates, docker-compose import; images and volumes with what uses them, cleanup with a preview, Podman secrets |
| ⚙️ [systemd and timers](https://firsttris.github.io/quadeck/systemd.html) | Edit any unit through overrides, verified before saving; timers with a schedule builder as the cron replacement |
| 📜 [Journal](https://firsttris.github.io/quadeck/dashboard.html#journal) | Follow units live or search the whole system journal by time range, boot, unit, program, priority and full text, with every field of an entry |
| ⬆️ [Updates](https://firsttris.github.io/quadeck/updates.html) | pacman (with AUR), apt, dnf, zypper, apk, rpm-ostree and container images as live jobs; reboot hints and Arch news |
| 🥾 [Boot](https://firsttris.github.io/quadeck/updates.html#boot-and-reboot) | Reboot, boot once into another entry, edit systemd-boot entries with every kernel parameter explained, second kernel on Arch |
| 🛟 [Backups](https://firsttris.github.io/quadeck/backups.html) | restic to a second disk, NAS, B2/S3 or a REST server, retention chosen by how far back you want to go, snapshots to browse and restore; a rest-server for your other Linux computers, set up with a one-line script, with a warning when one falls behind |
| 💽 [Disks and files](https://firsttris.github.io/quadeck/disks.html) | SMART health with plain advice and a year of history, standby time and spin-ups, usage with a 30-day trend and a warning before a disk is full, rings that show which folders use the space, an fstab editor that checks every change; a two-pane file explorer that edits text, handles archives and previews photos, PDFs and videos |
| 🌐 [Network and reverse proxy](https://firsttris.github.io/quadeck/network.html) | Interfaces, LAN devices (vendor, services, Wake-on-LAN, alert on new ones), ports with the container behind them, firewall; Caddy domains in a dialog |
| 🚀 [Speed test](https://firsttris.github.io/quadeck/network.html#speed-test) | Device ↔ server and server ↔ internet with a live gauge in Mbit/s and MB/s; optional daily runs with a graph and an alert when the line gets slow |
| 🔐 [Users](https://firsttris.github.io/quadeck/users.html) · [Shares](https://firsttris.github.io/quadeck/shares.html) · [SSH](https://firsttris.github.io/quadeck/ssh.html) | Accounts and groups, SMB and NFS shares, SSH keys and hardening with a lock-out guard |
| 🖥️ [Terminal](https://firsttris.github.io/quadeck/terminal.html) | A shell on the server and inside containers in the browser: off by default, bound to the unlock, home network only |
| 🔔 [Notifications](https://firsttris.github.io/quadeck/notifications.html) | ntfy, Gotify, Telegram, e-mail or webhook when something fails, a disk fills up, the internet is slow or updates are waiting; in the language you use Quadeck in |

Also: power usage and its cost, [hardware details](https://firsttris.github.io/quadeck/hardware.html) (memory slots,
GPU passthrough, stable USB paths), a command palette (<kbd>Ctrl</kbd>+<kbd>K</kbd>), five color themes and three
animation levels, English and German, installable on a phone's home screen, login with a
[passkey](https://firsttris.github.io/quadeck/security.html#login), a read-only mode and an unlock that expires after
15 minutes.

## Screenshots

<table>
  <tr>
    <td colspan="2"><a href="docs/screenshot-widgets.png?raw=true"><img src="docs/screenshot-widgets.png" alt="Quadeck start page in edit mode: the widget catalog with apps, storage, timers, shares, CPU, RAM, GPU, power, updates, backups, single disks, top containers, notifications, network devices and speed test"></a><br><sub><b>Start page</b>: your apps and the widgets you pick · <a href="https://firsttris.github.io/quadeck/dashboard.html">docs →</a></sub></td>
  </tr>
  <tr>
    <td width="50%"><a href="docs/screenshot-services.png?raw=true"><img src="docs/screenshot-services.png" alt="Services: everything systemd runs, containers from Quadlets, system services and scheduled jobs, with start at boot, status, CPU and RAM"></a><br><sub><b>Services</b>: everything systemd runs, with CPU and RAM · <a href="https://firsttris.github.io/quadeck/quadlets.html">docs →</a></sub></td>
    <td width="50%"><a href="docs/screenshot-quadlets.png?raw=true"><img src="docs/screenshot-quadlets.png" alt="Quadlet editor: jellyfin.container as a form with image, ports, volumes and environment"></a><br><sub><b>Quadlet editor</b>: form and text on the same file · <a href="https://firsttris.github.io/quadeck/quadlets.html#quadlet-editor">docs →</a></sub></td>
  </tr>
  <tr>
    <td><a href="docs/screenshot-system.png?raw=true"><img src="docs/screenshot-system.png" alt="Updates: Arch news, pacman and AUR updates with a reboot hint, container images"></a><br><sub><b>Updates</b>: packages, AUR and container images · <a href="https://firsttris.github.io/quadeck/updates.html">docs →</a></sub></td>
    <td><a href="docs/screenshot-disks.png?raw=true"><img src="docs/screenshot-disks.png" alt="Disks: SMART verdict and advice per disk"></a><br><sub><b>Disks</b>: SMART with plain advice · <a href="https://firsttris.github.io/quadeck/disks.html">docs →</a></sub></td>
  </tr>
  <tr>
    <td><a href="docs/screenshot-backups.png?raw=true"><img src="docs/screenshot-backups.png" alt="Backups: last run, next run, repository size and target, what is backed up with its exclusions, recent runs and the snapshots to browse"></a><br><sub><b>Backups</b>: restic with snapshots to browse · <a href="https://firsttris.github.io/quadeck/backups.html">docs →</a></sub></td>
    <td><a href="docs/screenshot-boot.png?raw=true"><img src="docs/screenshot-boot.png" alt="Boot and reboot: systemd-boot entries, boot loader, kernels"></a><br><sub><b>Boot</b>: entries, one-time boot, kernels · <a href="https://firsttris.github.io/quadeck/updates.html#boot-and-reboot">docs →</a></sub></td>
  </tr>
  <tr>
    <td><a href="docs/screenshot-proxy.png?raw=true"><img src="docs/screenshot-proxy.png" alt="Reverse proxy: Caddy domains and their targets"></a><br><sub><b>Reverse proxy</b>: Caddy domains with their options · <a href="https://firsttris.github.io/quadeck/network.html#reverse-proxy">docs →</a></sub></td>
    <td><a href="docs/screenshot-speedtest.png?raw=true"><img src="docs/screenshot-speedtest.png" alt="Speed test: gauges for this device and the internet, results in Mbit/s and MB/s, the graph over 30 days, automatic runs"></a><br><sub><b>Speed test</b>: live gauge and graph over time · <a href="https://firsttris.github.io/quadeck/network.html#speed-test">docs →</a></sub></td>
  </tr>
  <tr>
    <td colspan="2"><a href="docs/screenshot-themes.png?raw=true"><img src="docs/screenshot-themes.png" alt="The start page in the five color themes: Quadeck, Nord, Ocean, Amethyst and Copper"></a><br><sub><b>Color themes</b>: Quadeck, Nord, Ocean, Amethyst, Copper</sub></td>
  </tr>
</table>

## Quadeck and the alternatives

Good tools exist for neighbouring jobs. Quadeck is for one home server that runs its containers as
**Podman Quadlets** under systemd, on the distribution you already have.

| | What it is | Where Quadeck differs |
|---|---|---|
| [Cockpit](https://cockpit-project.org/) | Red Hat's web console for Linux servers, with a Podman plugin | Built around Quadlets: writes and checks Quadlet files, finds your services through Caddy and Podman, and brings the home server parts (backups, SMART, shares, updates) into one dashboard |
| [Portainer](https://www.portainer.io/) | Container management UI that runs as a container with the Docker or Podman socket | Runs on the host as two systemd services; containers are systemd units from Quadlet files instead of stacks kept inside the tool |
| [CasaOS](https://casaos.io/), [Umbrel](https://umbrel.com/) | Home server layer with an app store, built on Docker | Stays on your distribution and on Podman; no app store, your Quadlet files are the source of truth |
| [Dockge](https://github.com/louislam/dockge) | Manager for Docker Compose stacks | For Podman Quadlets; a `docker-compose.yml` can be imported into Quadlet files |

## Quick start

Quadeck is one binary that runs as two systemd services: the web app as an unprivileged user and a small root helper.
You need Linux on x64 or arm64 (glibc or musl) and, for containers, Podman with its API socket; Quadlets need
Podman 4.4 or newer. Caddy, smartmontools, Samba, the NFS server and OpenSSH are optional: a page offers to install
them when they are missing.

Pick the way that suits your server:

- **Install script** (recommended): downloads the right binary, verifies its checksum and sets up both services.

  ```bash
  sudo systemctl enable --now podman.socket
  curl -fsSL https://raw.githubusercontent.com/firsttris/quadeck/main/install.sh | sudo sh
  ```

- **By hand:** binary, user and units step by step under
  [Manual installation](https://firsttris.github.io/quadeck/installation.html#manual-installation).
- **From an agent:** give Claude Code or another coding agent this repository and SSH access to your server and say:
  "Install Quadeck on my server following the [installation guide](https://firsttris.github.io/quadeck/installation.html)."

Then open the printed link **http://\<host\>:8484/setup?token=…** and set your admin password. Behind a reverse proxy
with HTTPS you can add passkeys and log in with your fingerprint, face or device PIN. Update later from the app (*Updates*) or with
`sudo quadeck update`; environment variables, the reverse proxy setup and uninstalling are in the
[installation guide](https://firsttris.github.io/quadeck/installation.html).

> [!IMPORTANT]
> The admin password is only the Quadeck login. Changes to the server (start, stop, save, install) are unlocked with
> the password of a **Linux administrator** (root or a member of `wheel` or `sudo`), checked by the root helper against
> `/etc/shadow`, see [Unlock](https://firsttris.github.io/quadeck/security.html#unlock).

### Runs on

| | Distribution | Notes |
| --- | --- | --- |
| ✅ | Arch Linux, Manjaro, EndeavourOS | everything, including kernel management |
| ✅ | Fedora, RHEL / AlmaLinux / Rocky 9.2+ | everything except kernel management |
| ✅ | Debian 13, Ubuntu 24.04+ | everything except kernel management |
| ✅ | openSUSE Tumbleweed | everything except kernel management |
| 🟡 | Debian 12, Ubuntu 22.04, Raspberry Pi OS (64-bit) | Podman is older than 4.4: containers yes, Quadlets no |
| 🟡 | Fedora Atomic (Silverblue, CoreOS, uCore …) | packages are layered with rpm-ostree, no removal |
| 🟡 | openSUSE MicroOS, Aeon | changes go through `transactional-update`, active after a reboot |
| 🟡 | Alpine, Devuan (no systemd) | dashboard, containers, disks, files and package updates; no units, timers, Quadlets or journal |
| 🟡 | Void (no systemd) | as above, without package updates (xbps is not supported) |
| ❌ | NixOS | standard Linux binaries need `nix-ld`, `/etc` is declarative |
| ❌ | 32-bit ARM (Raspberry Pi OS 32-bit) | no Bun build for it |

Quadeck manages the **system (rootful) Podman**: `/run/podman/podman.sock` and Quadlets in `/etc/containers/systemd`.
Boot entries need systemd-boot. `quadeck doctor` shows what Quadeck finds on your machine, and CI starts the binary in a
container of each distribution above. Feature by feature: the
[feature matrix](https://firsttris.github.io/quadeck/installation.html#feature-matrix).

## FAQ

<details>
<summary><b>What does Quadeck cost?</b></summary>

Nothing: it is open source under the AGPL-3.0. A commercial license without the AGPL's obligations is available via
[teufel-it.de](https://teufel-it.de).
</details>

<details>
<summary><b>Is there a web UI for Podman Quadlets?</b></summary>

Yes, that is what Quadeck is: it lists, starts, stops and edits Quadlet units, checks every change with Podman's own
Quadlet generator before saving, keeps a history of each file, and imports `docker-compose.yml` files into Quadlets.
See [Units and Quadlets](https://firsttris.github.io/quadeck/quadlets.html).
</details>

<details>
<summary><b>Does Quadeck work with Docker?</b></summary>

No, it is built for Podman. Coming from Docker, the
[compose import](https://firsttris.github.io/quadeck/quadlets.html#compose-import) turns a `docker-compose.yml` into
Quadlet files.
</details>

<details>
<summary><b>Does it manage rootless Podman?</b></summary>

Not yet. Quadeck manages the system (rootful) Podman and the Quadlets in `/etc/containers/systemd`; rootless containers
and user Quadlets of other users are not shown.
</details>

<details>
<summary><b>Why does it not run as a container?</b></summary>

Because it manages the host: systemd, packages, disks, users and boot entries. It is one binary with two systemd
services instead: a web app without root, and a small root helper with a fixed list of actions behind a Unix socket.
See [Security](https://firsttris.github.io/quadeck/security.html).
</details>

<details>
<summary><b>Is it secure?</b></summary>

Quadeck controls a server, so its design starts from the question "what can go wrong when the web app is compromised?".
No independent audit exists yet, but the code is open and the design is documented:

- **Two processes:** the web app runs as the unprivileged `quadeck` user in a systemd sandbox; only the root helper
  changes the server, one route per action with its own validation, no "run this command" route, no shell.
- **Unlock:** every change needs the password of a Linux administrator, checked inside the helper; the unlock is bound to
  the session and expires after 15 minutes.
- **Requests:** every write must come from Quadeck's own origin with the session's CSRF token; failed logins are
  throttled, and an optional read-only mode turns off all changes.

Details in [Security](https://firsttris.github.io/quadeck/security.html). Found a problem? Please tell the maintainer
before publishing details, see [Reporting](https://firsttris.github.io/quadeck/security.html#reporting).
</details>

<details>
<summary><b>Which distributions and hardware does it run on?</b></summary>

x64 and arm64 (Raspberry Pi with a 64-bit OS included) on Arch, Fedora, RHEL and its rebuilds, Debian, Ubuntu, openSUSE
and more, see [Runs on](#runs-on).
</details>

<details>
<summary><b>Can I open it to the internet?</b></summary>

It is made for your LAN. Put a VPN or a reverse proxy with its own authentication in front of it before you reach it
from outside, see [Behind a reverse proxy](https://firsttris.github.io/quadeck/installation.html#behind-a-reverse-proxy).
</details>

## Documentation

Everything in detail, with search: **https://firsttris.github.io/quadeck/**, starting with a tour in pictures; all pages
at a glance in the [Overview](https://firsttris.github.io/quadeck/overview.html). To get started:
[Installation](https://firsttris.github.io/quadeck/installation.html) and
[Start page and apps](https://firsttris.github.io/quadeck/dashboard.html); for the background:
[Security](https://firsttris.github.io/quadeck/security.html) and
[Development](https://firsttris.github.io/quadeck/development.html); to extend it:
[Plugins](https://firsttris.github.io/quadeck/plugins.html).

## Development

[![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Bun](https://img.shields.io/badge/Bun-000000?logo=bun&logoColor=white)](https://bun.sh)
[![TanStack](https://img.shields.io/badge/TanStack-Start%20%7C%20Router-ff4154?logo=reactquery&logoColor=white)](https://tanstack.com/start)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind%20CSS-06b6d4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com)
[![SQLite](https://img.shields.io/badge/SQLite-Drizzle-003b57?logo=sqlite&logoColor=white)](https://orm.drizzle.team)
[![Playwright](https://img.shields.io/badge/Playwright-2ead33?logo=playwright&logoColor=white)](https://playwright.dev)

Requirements: Bun in the version from `packageManager` in `package.json`, and Git. Bun is runtime, package manager and
compiler at once.

```bash
git clone https://github.com/firsttris/quadeck && cd quadeck
bun install
QUADECK_DATA_DIR=.data QUADECK_FIXTURES=fixtures/demo bun run dev   # http://localhost:3000 with demo data
```

With `QUADECK_FIXTURES=fixtures/demo` every collector and helper backend reads a demo host (a Fedora NAS with eight
containers, failed units, timers, SMART data, shares and a network) from JSON instead of the machine, so no root is
needed. The UI uses the React API, rendered by [TanStack Redact](https://github.com/TanStack/redact); one binary per
platform comes from `bun build --compile`. Architecture, tests and releases:
[Development](https://firsttris.github.io/quadeck/development.html).

| Folder | Contents |
|---|---|
| `src/main.ts` | Binary entry: CLI (`serve`, `helper`, `update`, `doctor` …), HTTP server, static assets |
| `src/server` | Collectors and the hub that pushes the live snapshot over SSE, login and guards, one backend per area (Quadlets, systemd, packages, disks, backups, shares, network …) |
| `src/server/privileged` | The root helper: every action that changes the server, behind a Unix socket and the unlock |
| `src/shared` | Types and pure logic for server and UI: ini editing, Quadlet keys, schedules, SMART assessment |
| `src/routes`, `src/components` | Pages, API routes and the UI |
| `fixtures/demo` | The demo host for development, tests and screenshots |
| `tests`, `e2e` | Vitest and Playwright |
| `docs`, `overrides` | The documentation, built with Zensical; `docs/index.md` is the home page with the tour in pictures |

## Contributing

Bugs and ideas are welcome as issues. If your distribution, package manager, GPU or firewall is handled wrong, include
the output of the command Quadeck ran (the error names it). Before a pull request, please run `bun run check`,
`bun run typecheck`, `bun run test` and `bun run test:e2e`.

---

<div align="center">

⭐ **Like Quadeck?** A [star on GitHub](https://github.com/firsttris/quadeck) helps others find it.

[Report a bug](https://github.com/firsttris/quadeck/issues/new) &nbsp;·&nbsp; [Request a feature](https://github.com/firsttris/quadeck/issues/new) &nbsp;·&nbsp; [Documentation](https://firsttris.github.io/quadeck/)

<sub>License: <a href="LICENSE">AGPL-3.0</a> · © Tristan Teufel and contributors<br>
Changed versions you pass on or run for others must offer their source code under the AGPL; a commercial license without these obligations is available via <a href="https://teufel-it.de">teufel-it.de</a>.<br>
Icons come from the <a href="https://github.com/homarr-labs/dashboard-icons">dashboard-icons</a> collection.<br>
Podman, Red Hat, systemd, Caddy, Cockpit, Portainer, CasaOS, Umbrel and Dockge are trademarks or projects of their respective owners. Quadeck is not affiliated with any of them.</sub>

</div>
