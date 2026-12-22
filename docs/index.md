---
title: Web UI for Podman Quadlets and systemd on your home server
description: >-
  Quadeck is the dashboard and server console for a Podman home server: containers, Quadlets,
  systemd, updates, disks, backups, shares, SSH and network in one place. One binary on the host.
hide:
  - navigation
  - toc
---

<!-- The page to pass on: what Quadeck does, in pictures. Installing and the details are on the
     linked pages; the pictures come from the demo data with bun run screenshots (development.md).
     The app has one dark look, so each picture serves both color schemes of this page. -->

<div class="showcase-hero" markdown>

<p class="showcase-kicker">Podman Quadlets and systemd, self-hosted</p>

# A desktop for your server

<p class="showcase-claim">Manage containers, updates, disks, backups and your network from the browser. Built on
Podman Quadlets and systemd, on the Linux distribution you already run.</p>

[Get started](installation.md){ .md-button .md-button--primary } [Source on GitHub](https://github.com/firsttris/quadeck){ .md-button }

<p class="showcase-hinweis" markdown>Open source, one binary on the host. [All pages at a glance](overview.md)</p>

</div>

<div class="showcase-shot showcase-shot--hero" markdown>
![Quadeck start page: the apps discovered from Caddy and Quadlets on the wallpaper, gauges for CPU, RAM, temperature and network with history, the Updates and Backups widgets, the dock with Quadeck's own apps](screenshot-dashboard.png){ width="1440" height="900" }
</div>

<div class="showcase-center" markdown>

## Apps, widgets and a dock

<p class="showcase-claim" markdown>Your apps as icons on the start page, widgets for load, updates and backups, and a dock with
Quadeck's own apps. Arrange it the way you like; on a phone it becomes a home screen. [Start page and apps](dashboard.md)</p>

</div>

<div class="showcase-feature" markdown>
<div markdown>
<span class="showcase-kicker">Services</span>

## Everything systemd runs, in one list

Quadlet units with their container, plain services, scheduled jobs and containers without a unit,
with status, memory and CPU. A page per service with configuration, log and usage over 30 days. A
container's healthcheck shows up under the container's name, not as a hash.

[Units and Quadlets](quadlets.md)
</div>
<div class="showcase-shot" markdown>
![Quadeck services: containers from Quadlets, system services and scheduled jobs, with start at boot, status, CPU and RAM](screenshot-services.png){ width="1440" height="900" loading="lazy" }
</div>
</div>

<div class="showcase-feature showcase-feature--flip" markdown>
<div markdown>
<span class="showcase-kicker">Quadlet editor</span>

## Checked by Podman before it is saved

Form and text on the same file, every change run through Podman's own Quadlet generator, a history
of each file, templates and a `docker-compose.yml` import. Any other unit is edited through
overrides, verified before saving.

[Quadlet editor](quadlets.md#quadlet-editor)
</div>
<div class="showcase-shot" markdown>
![Quadeck Quadlet editor: jellyfin.container as a form with image, ports, volumes and environment](screenshot-quadlets.png){ width="1440" height="900" loading="lazy" }
</div>
</div>

<div class="showcase-feature" markdown>
<div markdown>
<span class="showcase-kicker">Updates</span>

## Packages and images as live jobs

pacman with AUR, apt, dnf, zypper, apk, rpm-ostree and container images, with a reboot hint and the
Arch news. Boot once into another entry, edit systemd-boot entries with every kernel parameter
explained.

[Updates and packages](updates.md)
</div>
<div class="showcase-shot" markdown>
![Quadeck updates: Arch news, pacman and AUR updates with a reboot hint, container images](screenshot-system.png){ width="1440" height="900" loading="lazy" }
</div>
</div>

<div class="showcase-feature showcase-feature--flip" markdown>
<div markdown>
<span class="showcase-kicker">Disks</span>

## SMART in plain words

A verdict and advice per disk with a year of history, standby time and spin-ups, usage with a
30-day trend and a warning before a disk is full. An fstab editor that checks every change, and a
two-pane file explorer.

[Disks and files](disks.md)
</div>
<div class="showcase-shot" markdown>
![Quadeck disks: SMART verdict and advice per disk](screenshot-disks.png){ width="1440" height="900" loading="lazy" }
</div>
</div>

<div class="showcase-feature" markdown>
<div markdown>
<span class="showcase-kicker">Backups</span>

## restic, without the command line

To a second disk, a NAS, B2/S3 or a REST server, with retention chosen by how far back you want to
go and snapshots to browse and restore. Your other Linux computers back up to the server, with a
warning when one falls behind.

[Backups](backups.md)
</div>
<div class="showcase-shot" markdown>
![Quadeck backups: last run, next run, repository size and target, what is backed up with its exclusions, recent runs and the snapshots to browse](screenshot-backups.png){ width="1440" height="1835" loading="lazy" }
</div>
</div>

<div class="showcase-feature showcase-feature--flip" markdown>
<div markdown>
<span class="showcase-kicker">Network</span>

## Domains for your apps in a dialog

Caddy domains with their options, interfaces, LAN devices with Wake-on-LAN, ports with the
container behind them and the firewall. A speed test from your device and to the internet, with
daily runs if you like.

[Network](network.md)
</div>
<div class="showcase-shot" markdown>
![Quadeck reverse proxy: Caddy domains and their targets](screenshot-proxy.png){ width="1440" height="900" loading="lazy" }
</div>
</div>

<div class="showcase-feature" markdown>
<div markdown>
<span class="showcase-kicker">Notifications</span>

## A message when something fails

ntfy, Gotify, Telegram, e-mail or webhook when a service fails, a disk fills up, a backup is too
old, the internet is slow or updates are waiting. Each problem once, then an all-clear, in the
language you use Quadeck in.

[Notifications](notifications.md)
</div>
<div class="showcase-shot" markdown>
![Quadeck notification settings: channels and the rules for failed services, unreachable web services, unhealthy containers, SMART, full disks, slow internet and backups](screenshot-notifications.png){ width="1440" height="900" loading="lazy" }
</div>
</div>

<div class="showcase-center" markdown>

<span class="showcase-kicker">Runs on</span>

## On the distribution you already have

</div>

<div class="showcase-cards" markdown>
<div markdown>
**Arch Linux**

Everything, including kernel management; also Manjaro and EndeavourOS.
[Runs on](installation.md#feature-matrix)
</div>
<div markdown>
**Fedora and RHEL**

Fedora, RHEL, AlmaLinux and Rocky 9.2+; Fedora Atomic with rpm-ostree.
[Runs on](installation.md#feature-matrix)
</div>
<div markdown>
**Debian and Ubuntu**

Debian 13 and Ubuntu 24.04+; a 64-bit Raspberry Pi as well.
[Runs on](installation.md#feature-matrix)
</div>
<div markdown>
**openSUSE**

Tumbleweed, and MicroOS or Aeon through `transactional-update`.
[Runs on](installation.md#feature-matrix)
</div>
</div>

<div class="showcase-center" markdown>

## Why Quadeck?

<p class="showcase-claim">Podman Quadlets are a clean way to run containers on a server. Quadeck adds the interface for them,
and for the rest of the server.</p>

</div>

<div class="showcase-cards showcase-cards--sechs" markdown>
<div markdown>
**Standard Linux underneath**

Changes go into the usual units and config files, so your containers and services keep running
without Quadeck.
</div>
<div markdown>
**Separated privileges**

An unprivileged web app and a small root helper; every change needs a Linux administrator's
password. [Security](security.md)
</div>
<div markdown>
**One binary**

Two systemd services on the host, x64 or arm64, glibc or musl. No container, no socket mounts.
</div>
<div markdown>
**Finds your apps by itself**

Services, their URLs and icons are found through Caddy, Podman and the Quadlet files.
</div>
<div markdown>
**English and German**

Interface and notifications in both, five color themes, installable on
a phone.
</div>
<div markdown>
**Open source**

AGPL-3.0; issues and pull requests welcome. [Development](development.md)
</div>
</div>

<div class="showcase-hero" markdown>

## Your server. <span class="showcase-akzent">On your desktop.</span>

<p class="showcase-claim">Install with one script, then open the printed link and set your admin password:</p>

```bash
sudo systemctl enable --now podman.socket
curl -fsSL https://raw.githubusercontent.com/firsttris/quadeck/main/install.sh | sudo sh
```

[Install](installation.md){ .md-button .md-button--primary } [Source on GitHub](https://github.com/firsttris/quadeck){ .md-button }

</div>
