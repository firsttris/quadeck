---
description: >-
  A shell on the server and in containers in the browser: off by default, home network only, and what is logged.
---

# Terminal

**Terminal** (in the dock) gives you a shell on the server and inside running containers in the
browser, without an SSH client. It is the most powerful thing Quadeck can do, so it is **off by
default** and needs the unlock.

## Switching it on

While it is off, the page shows these settings:

- **Switch the terminal on.** Saving the settings and opening a session need the
  [unlock](security.md#unlock).
- **Home network only** (on by default): requests from public addresses are refused, also typing into
  an open session. Loopback, private IPv4 (10/8, 172.16/12, 192.168/16), 100.64/10 (CGNAT,
  Tailscale), link-local and IPv6 ULA (fc00::/7) count as home network, so WireGuard or Tailscale
  work. Behind a reverse proxy the address comes from `X-Forwarded-For`, but only from a
  [trusted proxy](security.md#sessions-and-failed-attempts).
- **End after time without input**: 15 minutes, 1 hour or 4 hours. Only typing counts; a running
  `htop` does not keep a session open.

Switching it off ends every open session.

## Sessions

- **+ New session** opens a shell **as the account that unlocked**, with its login shell and
  environment (`runuser -l`). Root only through `sudo`. In unlock modes without a system account
  (Quadeck password, no unlock) it is the first administrator account.
- **Shell in the container** (**⋯** menu of a running container on the
  [Services page](quadlets.md#services)) runs `podman exec -it <container>` with `bash`, or `sh`.
  Rootful Podman only. `Ctrl-P Ctrl-Q` goes to the program instead of detaching.
- Tabs keep running when you leave the page and come back with the last 128 KiB of their screen.
  After a lost connection, click **reconnect**.
- Change the font size or go full screen; select to copy, paste with Ctrl+Shift+V.
- On a phone an extra bar has **Esc, Ctrl, Tab and the arrow keys** (Ctrl applies to the next key).
- At most 8 sessions per unlock.

A session ends on `exit`, on ×, after the time without input, when the terminal is switched off, when
you **lock**, and when you log out or end the login under *Settings › Account*. After a login expires
or after `quadeck passwd`, this can take up to an hour. An unlock that simply runs out does not end a
session in use. With `QUADECK_UNLOCK=none` there is no unlock to take back, so logging out ends no
session.

## What is logged

`journalctl -u quadeck-helper` shows who opened which terminal, when it ended and why. **What is
typed is never logged or stored**; the screen is kept only in memory until the session ends.

## Not for the internet

> [!WARNING]
> If Quadeck is reachable from the internet, leave the terminal off, or keep *Home network only* on
> and use a VPN. Otherwise anyone with your Quadeck login **and** an administrator password gets a
> shell.

## How it works

<details>
<summary>Technical details</summary>

The root helper runs the shell in a pseudo terminal. Output reaches the browser
([xterm.js](https://xtermjs.org)) as server-sent events, keystrokes return as POST requests with the
CSRF token. Only the login session that opened a terminal can read, type into or close it, and its id
is a random 192-bit value. The [demo](development.md) never starts a process: its shell is pretend.

</details>
