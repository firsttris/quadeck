---
description: >-
  Network in Quadeck: interfaces, devices and Wake-on-LAN, ports, firewall, routes and DNS, Caddy reverse proxy and speed test.
---

# Network

Find out why you can't reach something and what is listening on port 8080, without a terminal. The **Network** page has:

| Tab | What you get |
|---|---|
| **Interfaces** | interfaces, routes and DNS |
| **Devices** | who else is in the LAN ([Devices](#devices)) |
| **Ports** | what listens, and who is behind it |
| **Firewall** | what the firewall lets through |
| **Speed test** | how fast the connection is ([Speed test](#speed-test)) |

**Reverse proxy**, next to it in the header, edits the Caddyfile ([Reverse proxy](#reverse-proxy)).

<img src="screenshot-network.png" alt="Network page: interfaces, listening ports with program, unit or container, firewall verdicts, routes and DNS" width="900">

## Interfaces

Each interface with its kind (LAN, Wi-Fi, VPN, Thread such as the `wpan0` of an OpenThread border router for Matter,
bridge, container, loopback, virtual), state, IPv4/IPv6 addresses (DHCP marked), gateway, link speed, MAC, MTU and
traffic since boot. A checkbox shows loopback and container veth interfaces.

## Devices

Every device in your home network with IP, MAC, name, vendor, announced services and when it was seen. You can name it,
add a note, mark it as known, or be told when an unknown one turns up.

**Scanning**

- The neighbour table is read every 5 minutes (no traffic); a ping sweep runs every 30 minutes (15 min to 6 h, or off:
  *Scan automatically*). *Scan now* sweeps at once. *Online* means seen in the last 10 minutes.
- Only your own private IPv4 subnets (10/8, 172.16/12, 192.168/16 on LAN, Wi-Fi, bridge and bond) are pinged, never VPN,
  container networks or the internet. Subnets wider than /22 are narrowed to the /24 around the server, so a scan is at most 1022 pings.
- Devices that block ping still show up if they answer ARP. `fping` makes the sweep faster.

**Per device**

- **Names** from reverse DNS (e.g. `laptop.fritz.box`) and mDNS. **Services** (printers, AirPlay, Chromecast, HomeKit,
  Matter, SSH, SMB, Home Assistant, ESPHome …) need `avahi-browse` (package `avahi-utils`).
- **Vendor** from the system's OUI list (`hwdata`, `ieee-data` or nmap), else a short built-in list. Phones and laptops
  with a *random MAC* per Wi-Fi network show no vendor, and a reset makes them a new device.
- **Check ports**: 17 common TCP ports, only on request and only in your own subnets.
- **Wake up** (Wake-on-LAN, UDP port 9 to the broadcast address; off in read-only mode).
- *Forget* removes a device. Unnamed devices not seen for 90 days are forgotten automatically.

The **New device** [notification](notifications.md) (off by default) fires for an unknown device found after the first
scan; naming it or marking it as known ends the alert. Everything stored stays in Quadeck's own database.

## Ports

Everything listening on TCP or UDP (`ss -tulpn`), IPv4 and IPv6 of one program in one row:

- **Port** and protocol, with a name for well-known ports.
- **Reachable**: *all interfaces* (0.0.0.0 or ::), *this machine only* (loopback) or a specific address. *only reachable
  from the network* hides the loopback rows.
- **Program**, with its systemd unit (linked to the [unit editor](systemd.md)) or container. Published container ports
  are included, even without a socket of their own.
- **Firewall**: the verdict below.

## Firewall

Quadeck reads **firewalld** (default zone, services, open ports) and **ufw** (allow rules, app profiles) and judges each
port reachable from the network:

| Verdict | Meaning |
|---|---|
| **open** | the firewall allows it, or there is no firewall |
| **blocked** | something listens, but the firewall drops connections from the network |
| **open (Podman)** | a published container port; Podman adds its own forwarding rules |
| **unclear** | hand-written nftables rules with a drop policy; Quadeck does not interpret them |

For blocked ports the tab shows the command to open them
(`firewall-cmd --permanent --add-port=… && firewall-cmd --reload` or `ufw allow …`). Often blocked is exactly right.

> [!NOTE]
> Without a firewall, everything listening on all interfaces is reachable in the LAN, and from the internet whatever the
> router forwards.

## Routes and DNS

Hostname, IPv4 and IPv6 default gateways with interface, DNS servers (with `systemd-resolved` the real upstream ones),
search domains and, on request, the full routing table.

## Reverse proxy

The page **Reverse proxy** shows the Caddyfile as one row per site block (domain → target and its options).

<img src="screenshot-proxy.png" alt="Reverse proxy: the Caddyfile found through caddy.container, domains with their targets" width="900">

### Adding or editing a domain

**New domain** or **Edit** opens a dialog:

| Field | What it does |
|---|---|
| **Domain(s)** | several separated by commas |
| **Target** | containers with a published port are suggested (`localhost:<port>`); several separated by spaces are load-balanced |
| **Only reachable from the home network** | requests from outside private address ranges (LAN, VPN) get 403 (`@outside not remote_ip private_ranges` + `respond @outside 403`) |
| **Password protection** | `basic_auth`, one user; only the bcrypt hash is written, kept unless you type a new password |
| **Compression** | `encode zstd gzip` |
| **Target uses HTTPS with its own certificate** | for Proxmox, UniFi and the like: `transport http { tls_insecure_skip_verify }` |
| **Local certificate** | `tls internal`, for names that do not exist on the internet |
| **Advanced** | more lines inside `reverse_proxy { … }` (e.g. `header_up`) and in the block; unknown lines are kept there as written |

More complex blocks (several `reverse_proxy` with paths, `file_server`, `handle` …) are edited as text with
**Edit as text …**, only that block. **Edit Caddyfile** opens the whole file; global options, snippets and `import` stay
as written.

### Which file

The page shows which file it uses and why. The first that applies:

1. `QUADECK_CADDYFILE` in `/etc/quadeck/quadeck.env` (fixed, not changeable in the UI).
2. A path picked in the UI (*Change path …*).
3. The Caddy Quadlet (image `caddy`, `caddy-…`): the `--config` path from `Exec=`, else `/etc/caddy/Caddyfile`, mapped
   to the host through its `Volume=` lines; works with the container stopped. If it is not mounted, changes would be
   lost: it is read-only and Quadeck names the `Volume=` line to add.
4. `caddy.service` on the host (`--config` of its `ExecStart`).
5. `/etc/caddy/Caddyfile`, if it exists. Otherwise the page asks for the path.

### Saving

You see the diff first. Writing needs the [unlock](security.md#unlock).

1. Caddy checks the new version (admin API, else `caddy validate` in a throwaway container or the host binary). If it
   rejects it, nothing is written and you see its message.
2. The previous version goes to *History* (restorable) and the file is written **in place**, so a single-file mount sees
   the change.
3. Caddy reloads without interruption (admin API, else `podman exec <container> caddy reload`, else
   `systemctl reload caddy`). If that fails, the old file is restored and Caddy keeps its previous config. If Caddy is
   not running, the file is read at the next start.

A change made elsewhere meanwhile is not overwritten. New domains appear as tiles on the overview. The admin API address
is `QUADECK_CADDY_ADMIN` (default `http://localhost:2019`).

## Speed test

Two measurements (ping, download, upload) with a live gauge and curve:

- **This device ↔ server**: your Wi-Fi or LAN, six seconds each way over four connections. Through a reverse proxy it
  includes the proxy.
- **Server ↔ internet**: the server's connection, measured the same way against Cloudflare (`speed.cloudflare.com`); the
  result names the location that answered (e.g. FRA). Nothing to install; one test at a time.

Results show Mbit/s (as connections are sold) and MB/s (Mbit/s ÷ 8, as file sizes). The last 50 are kept in a history.

### Automatic measurement

**Measure automatically** (off by default) runs the internet test daily or every six hours from a chosen hour. A graph
shows 7, 30, 90 or 365 days of manual and automatic results; they are kept for a year.

> [!WARNING]
> Each run downloads at full speed for a few seconds (about 400 MB at 500 Mbit/s). With a data cap, choose daily.

The [notification](notifications.md) rule *Internet slow or down* (off by default) fires below a share of the usual
download (average of the last 7 days, default 50 %) or below a fixed Mbit/s value. A slow or failed run is repeated 15
minutes later; only if that is bad too you get the message, and an all-clear once a run is fine.
