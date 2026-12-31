---
description: >-
  The Quadeck start page: how apps are discovered, tiles, icons, health, gauges, widgets, several desktops and the command palette.
---

# Start page and apps

**Start** is your desktop: the apps of your server on the wallpaper, gauges, storage, the next timers, your shares and any
[widgets](#adding-widgets) you add. It finds everything by itself; you only edit layout, widgets, tiles and links.

<img src="screenshot-dashboard.png" alt="Start page: the apps on the wallpaper, gauges and the Updates and Backups widgets, the dock" width="900">

## Desktop, dock and windows

- The **dock** at the bottom of every page has Quadeck's own apps. A red number counts what needs attention: failed
  services, disks with a finding, failed or overdue backups.
- An app opens as a **window** with its sections in the header; below 1280 px it fills the screen between top bar and dock.
  × or the Quadeck logo lead back. Bookmarks and the back button work as usual.
- The **top bar** has the host and its connection (click: *Hardware*), the search (**Ctrl+K**), a running job, the unlock and
  the time.

| Dock app | What is in it |
|---|---|
| **Files** | [file explorer](disks.md#file-explorer), [Shares](shares.md) |
| **Services** | [every service](quadlets.md), Podman (images, volumes, secrets, settings), [Journal](#journal) |
| **Disks** | [SMART, space, mounting](disks.md) |
| **Backups** | [restic backups](backups.md) of the server and of clients |
| **Updates** | [updates and installed packages](updates.md) |
| **Network** | [interfaces, devices, ports, firewall, speed test](network.md), reverse proxy |
| **Terminal** | a [shell on the server](terminal.md) |
| **Settings** | General (appearance, [plugins](plugins.md), account, log of changes), [Notifications](notifications.md), Access ([users](users.md), [SSH](ssh.md)), [Hardware](hardware.md) (with boot and restart) |

On a phone the dock has four apps: Files, Services, Disks and Backups. The others are icons on the start page, movable like
your own apps.

### Add to your home screen

Quadeck then opens like an app, without the browser's bars:

| Device | How |
|---|---|
| Android (Chrome) | menu → *Install app* or *Add to home screen* |
| iPhone, iPad (Safari) | share menu → *Add to Home Screen* |
| Computer | install icon in the address bar |

Chrome offers the install only over HTTPS, so use a [reverse proxy](installation.md#behind-a-reverse-proxy) with a domain;
over plain `http://` you get a shortcut that opens in the browser. Without a connection to the server the app shows the
browser's error page.

## How services are discovered

Quadeck builds each tile from these sources; later ones override earlier ones:

1. **Caddy** supplies the public URL: every route with a host and a reverse proxy is a candidate. Caddy in a container works too.
2. **Containers**: the route's upstream (`jellyfin:8096`, `localhost:8096`, `10.88.0.5:8096`) is matched to a Podman
   container by name, network alias, IP or published port. Unmatched targets, such as another machine on the LAN, stay
   external tiles.
3. **Unit**: each Quadlet container is linked to its unit, for the journal and restarts.
4. **Labels in the Quadlet file**:

   ```ini
   [Container]
   Label=quadeck.name=Jellyfin
   Label=quadeck.group=Media
   Label=quadeck.icon=jellyfin          # slug from dashboard-icons, or glyph:play
   Label=quadeck.url=https://jf.example.de
   Label=quadeck.hidden=true
   ```

   `quadeck.url` also gives a container without a Caddy route a tile. Only `http(s)` URLs are accepted.
5. **Your edits** in the UI win. Empty fields keep following the discovery.

Without a label, the name comes from the container or the Caddy host. Without `quadeck.group`, known applications are sorted
into groups (media, downloads, home automation …), the rest into *Apps*, manual links into *Links*.

A **stopped** Quadlet keeps its tile, shown as down, so you can start it. A **deleted** one (container and unit gone) loses
its tile at once, even while its route is still in the Caddyfile.

### App tiles

A tile is the icon with its name. A dot means something is wrong (hover to see what):

- **red**: container stopped, health check failing, or a link that does not answer;
- **yellow**: health check still starting, or the address is slow or does not answer although the container runs.

A right click (phone: hold) opens the menu: open, edit, move, hide.

### Manual links

For devices without a Quadlet (router, printer, NAS, another host) use **Add link** (*Customize › Link*, or right click on
the wallpaper): name, URL, group, icon, and whether the URL is health-checked.

### Editing a service

**Edit** in an app's menu (or a click while customizing) changes name, group, URL and icon; empty fields follow the
discovery. You can also pin a tile (first in its group) or hide it. Bring hidden ones back under *Customize › View*.

### Icons

Icons come from [dashboard-icons](https://github.com/homarr-labs/dashboard-icons), matched by image, unit and host name
(aliases such as `ha` → `home-assistant` work). They are cached in `/var/lib/quadeck/icons`, so they work offline.

Without a match Quadeck takes the service's favicon (`<link rel="icon">` from the same origin, else `/favicon.svg`, else
`/favicon.ico`), otherwise a neutral symbol. `quadeck.icon=glyph:name` forces a built-in glyph.

### Health

- With a Podman healthcheck, the tile shows its result (healthy, unhealthy, starting).
- Without one, Quadeck sends `HEAD` to the URL every 60 seconds. If the connection drops or the answer is 405 or 5xx, it
  tries `GET`, which counts. Both share an 8-second limit.
- If the server cannot reach the public URL (split DNS), it checks the Caddy route's upstream instead. This includes manual
  links to sites Caddy serves (same host and port).
- Manual links are checked unless you switch that off. A stopped container is always down.

## Arranging the start page

Apps, groups, folders and widgets share one grid. **Right click** (phone: hold half a second) shows what you can do:

| On | |
|---|---|
| an app | open, edit, move to a group, to a new one or by itself onto the desktop, hide |
| a group's name | rename, show as folder, dissolve, put on another desktop, hide |
| a widget | settings, move and resize, put on another desktop, remove |
| a desktop's name | rename |
| the wallpaper | add widget or link, new desktop, wallpaper, icon size, close gaps, customize |

Shift + right click opens the browser's own menu.

**Customize** (top bar, `E`, or *Edit the overview* in the command palette) is for moving things. Widgets and apps get a small
×, and a bar above the dock has **Widget**, **Link**, **View** (wallpaper, groups, icon size, hidden apps, close gaps, reset)
and **Done**.

- **Groups**: drag by the name, click the name to rename. You can resize a group, but not make it lower than its apps need.
- **Folders**: a group can be shown as one icon that opens.
- **Apps** move within a group, onto another one, or out onto the wallpaper. Drop one lone app onto another to make a new
  group. **Reset to automatic** in the app's dialog returns a detected service to its `quadeck.group`.
- **Widgets**: drag anywhere (touch: by the grip), resize at the bottom-right corner. Metric widgets can be as small as two
  columns.
- **Gaps**: dragged tiles trade places, and tiles only move up by themselves. **Close gaps** fills holes in reading order.

### Groups and icon size

Under *Customize › View* and in the wallpaper's menu:

- **Groups**: *Glass* panes, or **No frame** (only name and apps; the pane appears on pointing or customizing).
- **Icon size**: Small, Medium (default) or Large, for all tiles; nothing moves.

### Layout and screen sizes

Each screen width has its own layout: phone 4 columns, tablet 6, desktop (content from 960 px) 12, large screens 14 (from
1760 px) up to 28 (from 3600 px). A width you have not arranged starts from the next smaller one.

**Reset to auto layout** restores default positions and Medium icons, opens folders and brings back hidden groups and removed
built-in widgets. Catalog widgets and desktops stay.

### Several desktops

The **+** above the dock while customizing (or *New desktop* in the wallpaper's menu) adds a desktop, up to eight. Their names
show above the dock.

- **Switch**: click the name, use the arrow keys, or swipe. Each browser remembers the open one.
- **Move**: drop a widget, group or app on a name while customizing, or use *To another desktop* in its menu.
- **Rename or delete**: click the open one's name while customizing. A deleted desktop's content goes back to the first one,
  which always stays.

Desktops and their content are the same in every browser.

### Adding widgets

<img src="screenshot-widgets.png" alt="The widget catalog: categories, search, every widget with what it shows, which are already on the overview, and Add buttons" width="900">

**Add widget** (*Customize › Widget*, or right click on the wallpaper) opens the gallery with categories and search. **+** adds
a widget at the bottom; on a computer you can also drag it into place. A removed built-in widget comes back from here.
**MULTIPLE** widgets can be added several times, each with its own settings (⚙ while customizing).

| Widget | Shows | |
|---|---|---|
| Updates | pending system, AUR and container image updates, reboot hint, last check | |
| Backups | last server backup and result, overdue clients of the backup target | |
| Disk | one file system: usage, 30-day trend and "full in …", SMART state, temperature (⚙: mount point) | multiple |
| Top containers | five running containers using the most memory or CPU (⚙: which) | multiple |
| Notifications | last five notifications, number of open problems | |
| Service | one systemd service: state, CPU and memory, start/stop/restart (after the unlock), journal (⚙: unit) | multiple |
| Network devices | devices online, new ones, **Wake** for offline devices you named | |
| Speed test | last internet test (down, up, ping), the last twelve as bars | |
| Logins | last five SSH logins (open ones marked) and failed attempts | |
| Link group | your bookmarks under a heading, up to 20, `http(s)` only (⚙: edit) | multiple |
| Note | text under a heading, up to 4000 characters; `http(s)` links are clickable | multiple |

A fresh install starts with **Updates** and **Backups**; Quadeck updates don't change an existing dashboard. The pencil edits
a note, also outside edit mode. Removing a note with text or a link group with links asks first. Widgets never change the
host, so they work in read-only mode too.

## Appearance

The UI is in German and English. It follows the browser's language; the switch in *Settings › Appearance* (and on the login
page) overrides it. E-mails and push messages use the language last picked there. The documentation uses the English labels.

**Color themes** (*Settings › Appearance*, or "color theme" in the command palette) are per browser: *Quadeck* (teal,
default), *Nord*, *Ocean*, *Amethyst*, *Copper* and *Light*. Ok, warning and error stay green, yellow and red; the terminal
stays black.

<img src="screenshot-themes.png" alt="The overview in the five color themes: Quadeck, Nord, Ocean, Amethyst and Copper" width="900">

Animations are short; the system's *reduce motion* setting turns them off (spinners keep turning).

### Wallpaper

Pick it in *Settings › Appearance*, *Customize › View* or the wallpaper's menu. The choice is per browser; behind an open app
the picture is blurred.

- **Built in**: *Harbour* (default), *Mountains*, *Calm* (drawn from the theme's colors).
- **Your own picture**: anything your browser can show. It is scaled to at most 3840 px, camera data such as the location is
  removed, and it is stored on the server for your other devices.
- **Find pictures**: search [Wallhaven](https://wallhaven.cc), [Openverse](https://openverse.org) and
  [Wikimedia Commons](https://commons.wikimedia.org) by words or topic, without an account.

About the search:

- Your server asks the sources, never your browser. The chosen picture is stored there; author, license and source are shown
  below the wallpapers.
- Wallhaven results are limited to safe for work, and often don't state who holds the rights. Openverse and Commons name the
  license.
- Openverse allows ten searches a day; a repeated search within a day does not count twice.

## Gauges and history

CPU, RAM, CPU temperature, network, GPU and power ([estimated](hardware.md#power)) show the current value and the last hour.
Click one for 1 h, 6 h, 24 h or 7 days with min/average/max. History is kept for seven days; gaps mean Quadeck was not
running.

### GPU

The card appears when a graphics card is detected; no root needed.

| GPU | Source | Values |
|---|---|---|
| NVIDIA | `nvidia-smi` | utilisation, VRAM, temperature, power, clock |
| AMD (amdgpu) | sysfs | utilisation, VRAM, temperature, power |
| Intel (i915, xe) | sysfs | clock relative to maximum (real utilisation needs root), VRAM on Arc |

### Temperature

The CPU temperature needs a hwmon sensor (`coretemp`, `k10temp`, `cpu_thermal` on ARM); without one the card says so.

## Failed units

The red number on **Services** counts units in the `failed` state. The services page shows why: out of memory (with the
limit), exit code, signal, timeout or start limit. To see problems on the start page, add the **Notifications** widget.

## Storage card

Usage of every data file system, and a SMART dot per disk (green, yellow, red; grey without SMART) that links to the
[disks page](disks.md).

Without a kernel sensor, the disk temperature is the last SMART reading (every 30 minutes, the tooltip says so). For live
values on SATA disks, load the [`drivetemp` module](disks.md#temperature-sensor).

## Timers card

The next six active timers with schedule and time to the next run; a red dot means the last run failed. **All** opens the
[timer editor](systemd.md#timers).

## Command palette

**Ctrl+K** (⌘K) or **Search** in the top bar: open services, jump to pages, start, stop or restart units (with the usual
confirmation), open their journal, *Edit the overview* or pick a *Color theme*. Just type to filter.

## Journal

**Journal** (under **Services**) has two views:

- **Live** follows `journalctl`: filter by unit, priority (errors, warnings, all) and text. The journal link on a unit, tile
  or failed unit opens it already filtered.
- **Search the system** searches the whole journal by time, boot, kernel or logins, unit or program, and full text.
