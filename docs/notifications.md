---
description: >-
  Quadeck notifications by mail, ntfy, Gotify, Telegram or webhook: channels, rules, no spam and retries.
---

# Notifications

Get told about problems on your phone, chat or inbox instead of checking the dashboard. Each problem is reported once,
with an all-clear when it is resolved.

<img src="screenshot-notifications.png" alt="Notifications: an ntfy channel, the rules, the currently reported problems and the last messages" width="900">

## Channels

| Channel | What you need |
|---|---|
| **ntfy** | server (`https://ntfy.sh` or your own) and topic; optionally an access token for protected topics. Subscribe to the topic in the ntfy app |
| **Gotify** | server URL and an application token |
| **Telegram** | a bot token from @BotFather and your chat ID (write to the bot once, then ask @userinfobot or look at `getUpdates`) |
| **Webhook** | a URL that accepts `POST` with JSON (`title`, `message`, `severity`, and `text`/`content` with both), so Discord, Slack, Mattermost and Home Assistant work without a template |
| **E-mail** | your provider's SMTP server: server, port, encryption, login, sender and recipients |

> [!WARNING]
> On ntfy.sh anyone who knows the topic name can read it. Pick one that cannot be guessed.

Add up to ten channels, pause them, and check each with **Test**. Tokens are stored in Quadeck's database (readable only
by the `quadeck` user) and never shown again.

### E-mail

- Buttons fill in server and port for Gmail, GMX, web.de, Posteo, mailbox.org, iCloud and Outlook.
- Most providers need an *app password*, not your normal one, and the sender must be your own address.
- Encryption: **SSL/TLS** (port 465), **STARTTLS** (port 587, required: never falls back to plain text), or **none**,
  only for a relay in your own network (e.g. a local Postfix) without a password.
- The subject carries the hostname and 🔴/🟠/✅; the body is plain text.
- A rejected login points to the app password, a TLS mismatch to the port/encryption pair.

### Language and priority

Messages use the language you last saw the UI in (language switch, else your browser's). ntfy and Gotify get *critical*
as urgent, *warning* as high, the update summary as normal and the all-clear as low.

## Rules

Each rule can be switched off:

| Rule | Fires when |
|---|---|
| Service or timer failed | a unit (containers included) is `failed`, with the reason (exit code, OOM kill) |
| Web service not reachable | a service tile's HTTP check fails for over 2 minutes |
| Container unhealthy | a healthcheck reports unhealthy, or a container without a unit exited with an error, for over 2 minutes |
| Disk reports problems (SMART) | the [SMART verdict](disks.md#the-verdict) is warning or critical |
| Disk almost full | usage above the threshold (50–99 %, default 90 %), or at the last 30 days' pace full in fewer than N days (default 14, 0 = off) |
| Backup failed or too old | the last [server backup](backups.md) failed, none succeeded for some days (default 2), or a [client](backups.md#backup-target-for-clients) is past its warning days; on by default |
| New device in the network | an unknown device appears in the LAN after the first scan ([Devices](network.md#devices)); naming it or marking it as known ends the alert, without all-clear; off by default |
| Internet slow or down | needs the automatic [speed test](network.md#speed-test): two runs in a row below the limit (relative or fixed Mbit/s) or Cloudflare unreachable; off by default |
| Updates available (daily) | once a day from the chosen hour, if the package and container image updates differ from the last message |

## How spam is avoided

- A problem is reported **once**; when it is gone, one all-clear follows if enabled ("backup.service is running again").
- Problems that appear together become **one message**; the highest severity sets the priority.
- A full disk counts as resolved only **3 % below** the threshold; "full in N days" only when the forecast is **3 days**
  later than the limit.
- Reported problems **survive a restart** of Quadeck.
- If a source cannot be read (systemd unreachable, SMART not installed), nothing is reported or cleared.

## If a message does not arrive

The page lists open problems and the last 50 messages with the result per channel, so you see why one failed.

- If **no channel** was reached, problems are sent again after 5 minutes (the update summary after an hour). If only
  some channels fail, it is logged, not retried.
- Without a channel nothing is sent, but problems still show on the page and in the *Notifications* widget. The first
  channel you add gets what is open then.

## Where this runs

In the web app; it needs no root.
