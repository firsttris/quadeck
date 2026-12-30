---
description: >-
  The Quadeck start page: how apps are discovered, tiles, icons, health, gauges, widgets, several desktops and the command palette.
---

# Start page and apps

**Start** is the first page, the desktop: the apps right on the wallpaper, gauges for the host, storage, the next timers and your shares, plus whatever you add from the
[widget catalog](#adding-widgets). Everything on it is discovered; the layout, the widgets, the
tiles and the links are the only things you edit.

<img src="screenshot-dashboard.png" alt="Start page: the apps on the wallpaper, gauges and the Updates and Backups widgets, the dock" width="900">

## How services are discovered

A service tile needs a name, a URL, an icon and a health state. Quadeck collects them from several
places and merges them in a fixed order; later sources override earlier ones.

1. **Caddy** supplies the public URL of every service. Quadeck reads Caddy's configuration from the
   admin API (`GET /config/` on `http://localhost:2019`), otherwise through `caddy adapt`, otherwise
   with its own Caddyfile reader (for Caddy inside a container, where the admin API is not reachable
   from the host). Every route with a host and a reverse proxy becomes a candidate.
2. **Containers**: the upstream of the route (`jellyfin:8096`, `localhost:8096`, `10.88.0.5:8096`)
   is matched to a Podman container by container name, network alias, container IP or published
   port. Targets that do not match a container stay as external tiles; nothing is guessed.
   When a container behind a route is **deleted** – the container and its unit are gone, e.g.
   *Delete Quadlet …* – the route no longer makes a tile, even though it is still in the
   Caddyfile; the tile disappears right after the deletion. A **stopped** Quadlet keeps its tile,
   shown as down, because its unit is still there and can be started again. Routes to hosts that
   never were a container (another machine on the LAN) are not affected.
3. **Unit**: the label `PODMAN_SYSTEMD_UNIT` that Quadlet sets on every container links it to its
   unit, so the tile knows its journal and can be restarted through systemd.
4. **Labels in the Quadlet file** refine or override the discovery:

   ```ini
   [Container]
   Label=quadeck.name=Jellyfin
   Label=quadeck.group=Media
   Label=quadeck.icon=jellyfin          # slug from dashboard-icons, or glyph:play
   Label=quadeck.url=https://jf.example.de
   Label=quadeck.hidden=true
   ```

   A container with `quadeck.url` but no Caddy route gets a tile too. Only `http(s)` URLs are
   accepted.
5. **Overrides** from the UI (name, group, URL, icon, pinned, hidden) have the highest priority.
   Empty fields keep following the discovery.

Names come from the label, the container name or the Caddy host, in title case. Groups come from
`quadeck.group`, otherwise from a built-in list of known applications (media, downloads, home
automation, …); everything else lands in *Apps*, manual links in *Links*.

### App tiles

An app is its icon with the name below it, no frame until the pointer is on it. A
dot on the icon means something is wrong and says what on hover: red when the container is
stopped or its health check fails, yellow when the container runs but its address does not
answer. A healthy app has no dot. A right click (on a phone: hold it) opens its menu: open, edit,
move, hide.

A group has as many columns as it covers on the desktop, so apps are equally far apart in every
group and beside them: a wider group gets more apps side by side, not more space between them, and
one pulled down to two columns holds exactly two. Its height follows while you pull.

Rows line up across groups too: the name and the padding of a group take exactly the height of one
row of apps. So two groups with one row, one below the other, end level with a group of three rows,
and their apps are level with its apps, at every icon size (not on phones, to save room).

Each number of columns keeps its own arrangement; one you have not arranged yet starts with the order of the
widest one you did. A tile you drag trades places: the others move aside, to the left or right.
Moving one to an empty spot can leave a hole, because tiles only move up by themselves:
**Close gaps** (*Customize › View*) moves every tile left and up into the holes, in reading order.

The page *Services & links* of earlier versions is gone; `/services` leads to
the start page.

### Manual links

Devices without a Quadlet (router, printer, another host, a NAS) are added with **Add link**
(*Customize › Link*, or a right click on the wallpaper): name, URL, group, icon (with the same search over dashboard-icons as when editing) and whether the URL is health-checked. They lie
between the discovered services and are edited in the same dialog.

### Editing a service

**Edit** in the menu of an app (or a click on it while customizing) opens **Edit <name>**: name,
group, URL and icon (with a search over the dashboard-icons collection) override the discovery,
empty fields follow it. Tiles can be pinned (always first in their group) and hidden; hidden
services are listed under *Customize › View* so they can be shown again.

### Icons

Icons come from [dashboard-icons](https://github.com/homarr-labs/dashboard-icons). Candidates are
built from the image name, the unit name and the Caddy host, including aliases such as `ha` →
`home-assistant`. Icons are cached under `/var/lib/quadeck/icons`, so the dashboard works offline
after the first load. Without a hit, the favicon of the service is used: the icon its start page
links to (`<link rel="icon">`, same origin only), else `/favicon.svg`, else `/favicon.ico`. Until
the server has found it, and for an hour after it found none, the tile shows a neutral category
glyph. `quadeck.icon=glyph:name` forces one of the built-in glyphs. An icon picked in the UI shows
right away, also when the automatic one could not be loaded.

### Wallpaper

*Customize › View*, the menu of the wallpaper and *Settings › Appearance* have the wallpapers that come
with Quadeck, a picture of your own, and **Find pictures**: a search at
[Wallhaven](https://wallhaven.cc), [Openverse](https://openverse.org) (free pictures, many from Flickr)
and [Wikimedia Commons](https://commons.wikimedia.org), by words or by topic. None needs an account. A
click makes a picture the wallpaper.

- Quadeck's server asks the sources, never your browser, and only while you search. The chosen picture is
  stored on the server and comes from there afterwards. Its author, license and source are shown below
  the wallpapers.
- Only pictures Wallhaven marks as safe for work are shown. Who holds the rights to them is often not
  stated there; Openverse and Wikimedia Commons name the license.
- Openverse allows ten searches a day without an account. Quadeck keeps the answers for a day, so the
  same search does not count twice.

**Groups** (in the same places) are panes of clear glass, or have **no frame**: only the name and the apps
on the picture; the pane then shows while you point at a group or customize.

**Icon size** (Small, Medium, Large) is in *Customize › View* and in the menu of the wallpaper and
applies to all tiles at once; the tiles stay as they are, so nothing moves. It is
stored with the layout, and *Reset to auto layout* sets it back to Medium.

### Health

A running container with a Podman healthcheck shows that result (healthy, unhealthy, starting).
Without a healthcheck, Quadeck sends `HEAD` to the service URL every 60 seconds. When `HEAD` fails
(the connection drops, or the answer is 405 or 5xx, as some devices such as loggers, printers or a
CCU3 do), it asks once more with `GET` and that answer counts; the body is never read, and both
requests share one 8-second limit. When the public URL is not reachable from the server itself
(split DNS), the direct upstream from the Caddy route is probed instead. Manual links are probed
unless health checking is switched off for them; a manual link on a site that Caddy serves (same host and port) gets
the same fallback, with its path and query on the upstream (`https://ccu3.home/addons/mui/` →
`http://192.168.178.26/addons/mui/`). A stopped container is "bad" regardless of the probe.

## Gauges and history

CPU, RAM, CPU temperature, network, GPU and power (estimated, see [Hardware → Power](hardware.md#power)) show the current value in a ring and the last hour as
a sparkline. A click opens the detail view with 1 h, 6 h, 24 h or 7 days, values under the mouse
and min/average/max. Samples are stored every 30 seconds in SQLite and kept for seven days; gaps
show when Quadeck was not running.

### GPU

The GPU card appears when a graphics card is detected; no root is needed for it.

| GPU | Source | Values |
|---|---|---|
| NVIDIA | `nvidia-smi` | utilisation, VRAM, temperature, power, clock |
| AMD (amdgpu) | sysfs | utilisation, VRAM, temperature, power |
| Intel (i915, xe) | sysfs | clock relative to the maximum clock (a real utilisation is only readable by root), VRAM on Arc |

### Temperature

The CPU temperature comes from hwmon (`coretemp`, `k10temp`, `cpu_thermal` on ARM). Without a
sensor the card says so instead of showing zero.

## Failed units

The red number on **Services** in the dock counts the units in the `failed` state. The services page lists them with the reason systemd recorded:
OOM kill with the memory limit that was hit, exit code, signal, timeout, start limit. To see problems
on the start page as well, add the **Notifications** widget.

## Storage card

Every mounted data file system with usage, and for every disk the SMART verdict as a dot (green,
yellow, red; grey for disks without SMART). The dot links to the [disks page](disks.md).

The disk temperature comes from the kernel (`nvme` sensors, `drivetemp` for SATA). When the kernel
has no sensor for a disk, the value from the last SMART read is shown instead (every 30 minutes;
the tooltip says so). For live values on SATA disks load the module:
`sudo modprobe drivetemp` and, to keep it after a reboot,
`echo drivetemp | sudo tee /etc/modules-load.d/drivetemp.conf`.

## Timers card

The next six active timers with their schedule in plain words and the time until the next run; a
red dot means the last run of the triggered service failed. **All** opens the timer editor on the
[units page](systemd.md#timers).

## Arranging the start page

The start page works like a desktop. Apps, groups, folders and widgets lie in one grid and can go
anywhere in it. A **right click** (on a phone: hold for half a second) on anything shows what can be
done with it:

| On | |
|---|---|
| an app | open, edit, move to another group, to a new one or by itself onto the desktop, hide |
| the name of a group | rename, show as folder, dissolve, put on another desktop, hide |
| a widget | settings, move and resize, put on another desktop, remove |
| the name of a desktop | rename |
| the wallpaper | add a widget or a link, new desktop, wallpaper, icon size, close gaps, customize |

Shift + right click still opens the browser's own menu.

**Customize** in the top bar (or `E`, or *Edit the overview* in the command palette) is for moving
things. Nothing shifts when it starts; every widget and app gets a small ×, and a bar above the dock
has **Widget**, **Link**, **View** (wallpaper, icon size, hidden apps, close gaps, reset) and
**Done**, which is also where *Customize* was in the top bar.

- **Groups** are as wide as their apps need, so small ones lie side by side. Drag a group by its
  name; it is never lower than its apps need, and can be
  pulled wider and taller, so that it ends level with the ones beside it. A click on the name renames it.
- **Folders**: a group can be shown as one icon that opens. It stays the same group.
- **Apps** move within their group, onto another group (it lights up), or out of it onto the
  wallpaper, where they lie by themselves. One such app dropped onto another makes a new group.
  Only the group is saved (for a detected service as its override, for your own link in the link
  itself). **Reset to automatic** in the app's dialog brings a detected service back to the group
  from its `quadeck.group` label.
- **Widgets** are dragged anywhere on them (on touch screens by their grip, so a finger still scrolls) and resized at the bottom-right corner. The metric
  widgets (CPU, RAM, temperature, network, GPU, power) can be as small as two columns and square;
  the history chart fills whatever height they have.

The layout is stored per screen width (desktop from 960 px content width with 12 columns, tablet
with 6, phone with 4) in SQLite. Large screens get more columns, 14 from 1760 px up to 28 from
3600 px, so the desktop reaches both edges and nothing gets wider. One you have not arranged yet
starts with the arrangement of the next smaller screen: apps stay on the left, the widgets go to
the right edge. Metric widgets start at a fixed height; the others size their
height to their content until you resize them yourself. **Reset to auto layout** restores the default
positions and the icon size, opens folders and brings hidden groups and removed built-in widgets
back; widgets added from the catalog stay, with their content. Layouts of earlier versions carry
over: the groups start where the apps card was.

### Several desktops

The **+** above the dock while customizing (or *New desktop* in the menu of the wallpaper) adds
another desktop, up to eight. With more than one, their names stay above the dock on the start page:

- **Switch** with a click on the name, the arrow keys left and right, or a swipe on a touch screen.
  Each browser remembers which one was open.
- **Move** a widget, a group or an app by dropping it on the name while customizing, or with
  *To another desktop* in its menu. An app from a group then lies there on its own. New widgets go
  on the desktop that is open.
- **Rename** or **delete** one: click the name of the open one while customizing. What was on a
  deleted desktop goes back to the first, which always stays.

The desktops and what is on them are the same in every browser. *Reset to auto layout* keeps them.

### Adding widgets

<img src="screenshot-widgets.png" alt="The widget catalog: categories, search, every widget with what it shows, which are already on the overview, and Add buttons" width="900">

**Add widget** (*Customize › Widget*, or a right click on the wallpaper) opens the gallery beside the
desktop, on phones at the bottom: every widget with what it shows, by category (system, storage, containers and services, network, other) and with a search.
Built-in widgets that are already on the overview are marked; a removed one comes back from here.
Widgets marked **MULTIPLE** can be added more than once, each with its own settings (⚙ in edit
mode). **+** puts a widget below the others; on a computer it can also be dragged to where it should
go. Position and size are kept per
width.

| Widget | Shows | |
|---|---|---|
| Updates | pending system, AUR and container image updates, the reboot hint, when it was last checked | |
| Backups | the last server backup with its result, clients of the backup target that are overdue | |
| Disk | one mounted file system: usage, 30-day trend and "full in …", SMART state, temperature (⚙: which mount point) | multiple |
| Top containers | the five running containers using the most memory or CPU (⚙: which) | multiple |
| Notifications | the last five notifications and how many problems are open | |
| Service | one systemd service up close: state, since when, CPU and memory of its container, start / stop / restart (after the unlock), its journal (⚙: which unit) | multiple |
| Network devices | how many devices are online, new devices, **Wake** for offline devices you gave a name | |
| Speed test | the server's last internet test (down, up, ping) with the last twelve as bars | |
| Logins | the last five SSH logins (open connections marked) and failed attempts | |
| Link group | your own bookmarks with a heading, up to 20; only http(s) addresses are accepted (⚙: edit) | multiple |
| Note | free text with a heading, up to 4000 characters; http(s) links become clickable, nothing else is interpreted | multiple |

A fresh install starts with **Updates** and **Backups** on the overview; an existing dashboard is
not changed by an update of Quadeck, the new widgets wait in the catalog.

A note opens for writing when it is added; the pencil edits it later, also outside edit mode.
Removing a note with text or a link group with links asks first. Widgets only change the dashboard, never the host, so they
work in read-only mode too.

## Command palette

**Ctrl+K** (⌘K) or **Search** in the top bar: open services, jump to pages, restart or stop units
(with the usual confirmation) and open their journal. It also switches the overview to edit mode
(*Edit the overview*), and sets the color theme (*Color theme: Nord* …). Typing filters across all of it.

## Journal

The **Journal** page streams `journalctl` live: filter by unit (the units of the overview are
offered as chips), by priority (errors, warnings, everything) and by text. The journal link on a
unit, a tile or a failed unit opens the page already filtered.
