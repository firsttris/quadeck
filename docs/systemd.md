---
description: >-
  Edit systemd units through overrides and schedule jobs with timers in Quadeck, checked before saving, with a history.
---

# systemd editor and timers

Change systemd units and schedule jobs in the browser, with a check before saving and a history. Quadeck works like
`systemctl edit` and `systemctl cat`, and uses timers as the cron replacement.

<img src="screenshot-unit-editor.png" alt="Unit editor: smb.service with its vendor file and an override edited as a form" width="900">

## Unit editor

Open **Services**, then **Edit unit** in the row menu of a unit that is not a Quadlet (or its **Configuration** tab). You
see the files that make up the unit:

- the **main file**, marked *from package* (`/usr/lib/systemd/system`), *own* (`/etc/systemd/system`), *generated* (e.g.
  by Quadlet) or *transient* (`systemd-run`);
- the **overrides** (drop-ins in `<unit>.d/`) in the order systemd applies them; later ones win.

### Vendor files stay vendor files

Package files are read-only. Change them with an override: **+ Add override** creates
`/etc/systemd/system/<unit>.d/override.conf` with only the keys you set. Package updates leave it alone, **Remove
override** restores the default. Own units in `/etc/systemd/system` are edited directly, and only those can be deleted.

- Quadlet-generated units work the same; change the container itself in the Quadlet file (the page points to it).
- For template instances (`foo@bar.service`), an override applies to that instance only.
- Quadeck's own units (`quadeck.service`, `quadeck-helper.service`, `quadeck-job-*`) are read-only.

### Form and text

The form explains the keys usually worth changing: description, dependencies, conditions, command, user, group, working
directory, environment, restart, timeouts, memory and CPU limits, nice, hardening (`NoNewPrivileges`, `ProtectSystem`,
`ProtectHome`, `PrivateTmp`, `ReadWritePaths`), timer schedule and `WantedBy`. In an override each field shows the
current value ("currently: …"). Other keys are listed and kept; **Text** edits the whole file.

### Verification

Saving is checked twice: a syntax check in the browser, then `systemd-analyze verify` on a copy. Errors show line numbers
and block saving; hints (unknown key, missing program or dependency) do not.

> [!NOTE]
> `ExecStart=`, `OnCalendar=` and `ListenStream=` are lists. An override with `ExecStart=/new/command` *adds* a second
> command, which systemd refuses for a simple service. Put an empty `ExecStart=` line first to reset the list.

### Saving, history, enable

- **Save …** shows the diff, offers a restart if the unit is active and runs `daemon-reload`.
- A file changed on disk since you loaded it is not overwritten: the save is refused.
- **History** keeps up to 30 versions per file in `/var/lib/quadeck-helper/unit-history` (also the original and deleted
  content) to load again.
- **Start at boot** runs `systemctl enable`/`disable`, like **Autostart** in the unit's row.

### New units

**New service → systemd service …** on the **Services** page creates a unit in `/etc/systemd/system` from a template:

- a permanent service that restarts on failure;
- a one-shot script at boot;
- a hardened service (`User=nobody`, `ProtectSystem=strict`, `ProtectHome`, `PrivateTmp`, `ReadWritePaths`);
- an empty skeleton.

**Create** verifies, writes, reloads systemd and, if chosen, enables and starts it (only `start` without an `[Install]`
section).

## Timers

A `.timer` starts a `.service` on a schedule. Output goes to the journal, `Persistent=true` catches up on runs missed
while the server was off, and you see the last and next run. You find them under **Services → Scheduled**.

<img src="screenshot-timers.png" alt="Timers: schedule, next and last run, result and command per timer" width="900">

### The list

Each timer shows its schedule in plain words ("daily 03:30"), next run, last run and result (ok, running, failed with
exit code, never), the service and its command. Timers made by Quadeck carry a *Quadeck* chip.

You can **Run now**, switch it on or off, open the **Journal**, or click the name to see the unit files.

### New schedule

**+ New schedule** creates a timer and its service:

- **Name** (becomes `<name>.service` and `<name>.timer`) and description.
- **Command**: run with `/bin/sh -c`, several lines allowed; quoting is handled for you.
- **Schedule**: every N minutes, hourly, daily, weekdays, monthly, or your own `OnCalendar=`. The next five runs are
  shown as you type.
- **Import from cron**: paste a line such as `30 3 * * 1-5 /usr/local/bin/backup.sh`; `@daily` and friends work. With
  both day of month and weekday set, note that cron means *or*, systemd *and*. `@reboot` is refused: use a plain unit.
- **As user** and **Working directory**.
- Options: *Catch up on missed runs* (`Persistent=true`), *Wait for network* (`network-online.target`), *Low priority*
  (`Nice=10`, idle I/O), *Start randomly up to … minutes later* (`RandomizedDelaySec`).
- **Template**: run a script, rsync backup, Podman image cleanup, SnapRAID sync and scrub, healthcheck ping.

The **Unit files** tab previews both files. Saving verifies them (on failure the previous files are restored), reloads
systemd and runs `enable --now` unless *Timer active* is off. If you later edit the files by hand, Quadeck only offers to
change the schedule.

### Other timers

Timers from packages or written by hand keep their files. **Change schedule …** adds a drop-in
`<timer>.d/50-quadeck.conf` that replaces `OnCalendar=`; triggers like `OnBootSec=` stay. **Restore default** removes it.
Only timers Quadeck created can be deleted.

### Schedule expressions

| Builder | `OnCalendar=` |
|---|---|
| every 15 minutes | `*-*-* *:00/15:00` |
| hourly at :05 | `*-*-* *:05:00` |
| every 6 hours | `*-*-* 00/6:00:00` |
| daily 03:30 | `*-*-* 03:30:00` |
| Mon–Fri 07:00 | `Mon..Fri *-*-* 07:00:00` |
| 1st of the month 04:00 | `*-*-01 04:00:00` |

`systemd-analyze calendar '<expression>'` on the host shows the same preview.
