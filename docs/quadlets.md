---
description: >-
  Services, actions, journal and the Quadlet editor of Quadeck: validation, history, templates, compose import and Podman settings.
---

# Units and Quadlets

See everything your server runs in one list, start and stop it, read its journal and edit Quadlet
files with checks and history.

## Services

**Services** has one row for everything systemd runs for you: Quadlet units with their container,
plain services, scheduled jobs and containers without a unit. A timer or socket that starts a listed
service is part of its row, not a row of its own.

- **Columns:** *Status* (for a container with a healthcheck its health) and RAM. Wider screens add
  *Kind* (container, network, volume, service, one-shot …), *Starts* (*at boot*, *by hand*, the
  schedule such as *daily 03:30*, or *on connection*), CPU over 15 minutes and the time since the
  last change.
- **Filters:** *All*, *Containers* (with every unit a Quadlet file makes), *System services*,
  *Scheduled* (opens the [timer editor](systemd.md#timers)) and *Problems only*.
- **Search** by name, image, file or description, within the filter.
- **Sort** by clicking **Service**, **Status**, **CPU** or **RAM**; a second click reverses, a third
  restores the default: problems first, then containers, then by name.
- **New service** offers a container from a template, a docker-compose import, a systemd service or a
  scheduled job.

### A service's page

A click on a name opens `/units/<name>`:

- **Overview**: how it starts and the next run, the app on the start page, image, ports, network,
  type, CPU and memory while it runs, and why it failed.
- **Configuration**: the Quadlet file in the [editor](#quadlet-editor), or the unit's files in the
  [systemd editor](systemd.md).
- **Log**: its journal, live.
- **Usage**: CPU and memory over time (containers).

### Quadlet files and healthchecks

The **Quadlet files** button shows every file in `/etc/containers/systemd`, also those without a
unit yet. Every Quadlet file also keeps a row in the list: systemd unloads a stopped Quadlet without
autostart, and the row lets you start it or switch autostart back on.

Podman runs a container's healthcheck (`HealthCmd`) as a timer and service with a long ID as its
name. Quadeck shows them as *plex (healthcheck)*, also in [notifications](notifications.md); the
raw unit name is the tooltip of the page's heading. The start page's timer card leaves them out.

### Actions

Each row has one button for the likely next step, **Start** or **Restart**, and a **⋯** menu with
the rest.

- **Start / Stop / Restart** go through systemd; only containers without a unit use the Podman API.
  Stopping a Quadlet container directly would only make systemd restart it, and `--rm` containers
  would vanish.
- Stop and restart ask for a confirmation that names the exact command. All of them need the
  [unlock](security.md#unlock).
- **Log** opens the unit's journal.
- **Edit Quadlet / Edit unit** opens the Quadlet file or the [systemd editor](systemd.md).
- **Delete Quadlet …** removes a Quadlet for good, see [Deleting](#deleting).

The timer view works the same way: **Run now** plus a menu for the schedule, the journal and the
unit files.

**Autostart** is the switch in the *Starts* column and, on narrow screens, on the service's page:

- On a normal unit it runs `systemctl enable/disable`. Units without an install section have no
  switch (`static`: another unit starts them).
- Quadlet units are generated, so `systemctl enable` does not apply. The switch writes
  `WantedBy=multi-user.target` into the file's `[Install]` section, or removes the
  `WantedBy=`/`RequiredBy=` lines (and an `[Install]` section left empty).
- For Quadlets this is saved like an edit (history, `daemon-reload`) and starts or stops nothing.

### Usage over time

The **Usage over time** tab of **Services** answers "which container eats my CPU and RAM?" for the
last 24 hours, 7 or 30 days.

- One row per container: average and peak CPU and RAM, how long it ran, a CPU sparkline.
- Sorted by CPU or RAM **used over the whole range** (average × share of the range it ran), so twenty
  minutes at 100 % do not beat a service that runs all day.
- **History** opens charts of CPU (average and peak) and RAM.
- Containers that are gone are under **Removed containers (n)**, dimmed and marked *removed*. These
  include one-off `podman run` containers with random names (`determined_mahavira`), from scripts, CI
  or cron. Quadeck's own Caddyfile check appears as `quadeck-caddy-check`.

Values are stored in 5-minute steps for 30 days under the container name, so the history continues
when a Quadlet re-creates the container. CPU is in percent of one core, as in `podman stats`;
averages only cover the time the container ran.

## Journal

The journal page has two tabs.

**Live** follows `journalctl -f`: all units or one (the chips are the container units and the failed
ones), all, errors or warnings, a search over what is on screen, pause and follow.

**Search the system** browses the whole journal:

- **Search** (`/` jumps there) covers the whole range as `journalctl --grep`, literal and
  case-insensitive. A `journalctl` built without PCRE2 searches the last pages here.
- **Time range**: 15 minutes, an hour, 24 hours (default), 7 days or everything.
- **Boot**: all, this one or an earlier one (`journalctl --list-boots`).
- **Area**: everything, **kernel** (`_TRANSPORT=kernel`, over all boots) or **logins & sudo** (auth
  and authpriv: sshd, sudo, polkit, logind).
- **Unit or program**: a name ending in `.service`, `.timer` … or a known unit filters with `-u`,
  anything else is the program (`SYSLOG_IDENTIFIER`, `-t`). Or click the source of a line.
- **From priority**: emergency to debug; info and above by default.

Results are newest first, grouped by day, 200 at a time (**Load older**), with counts of errors and
warnings and a small chart above. A click on a message shows its details and **All fields**, where
you can copy it or filter by its source. The filters are part of the address, so you can bookmark or
send a search.

## Quadlet editor

Open it with **Edit Quadlet** on a container, **New service › Container from a template** or the
**Quadlet files** button. It lists every file in `/etc/containers/systemd` (`QUADECK_QUADLET_DIR`):
`.container`, `.pod`, `.network`, `.volume`, `.kube`, `.image` and `.build`, including one level of
subdirectories, each with the state of its unit.

<img src="screenshot-quadlets.png" alt="Quadlet editor: jellyfin.container as a form" width="900">

### Form and text, same file

The **form** shows the keys that matter, each explained: image, name, ports, volumes, environment,
network, auto-update, labels, healthcheck and more, plus the usual `[Unit]`, `[Service]` and
`[Install]` keys. **Text** shows the whole file with line numbers.

The form edits line by line: changing a field changes only that `Key=` line. Comments, the order and
keys the form does not know stay as they are.

### Validation

**Check** (also run before saving) does two things:

1. Quadeck's own lint with line numbers: unknown keys for the file type, duplicate single-value
   keys, a `.container` without `Image=`, references to missing `.network`, `.volume` or `.pod`
   files.
2. A dry run of the real Quadlet generator (`quadlet -dryrun` on a copy of the directory). Errors are
   mapped back to lines, and you can view the generated systemd unit.

Errors block saving, warnings do not.

### Saving

**Save …** shows the diff against the file on disk and lets you choose whether to restart the unit.
The file is written, then `systemctl daemon-reload` runs. Saving needs the
[unlock](security.md#unlock).

- If the restart fails, the file stays saved and the error points to the journal.
- If the file changed on disk since you opened it, the save is refused instead of overwriting it.
- A new file never replaces an existing one of the same name.

### History

**History** lists the saved versions, shows the diff against the editor content and loads one back.
It is a git repository in `/var/lib/quadeck-helper/quadlets.git`, so no `.git` appears in `/etc`.
Without `git` on the host, everything except the history works.

### New files and templates

**New** creates a file from a template: web service with a published port, PostgreSQL database, empty
container, network, volume, pod. The name becomes the file and unit name (`name.container` →
`name.service`, `name.network` → `name-network.service`).

### Compose import

**Compose import** turns a `docker-compose.yml` into Quadlet files: a `.container` per service, a
`.volume` per named volume and one `.network` per project.

- Translated: image, ports, volumes, environment, env files, command, entrypoint, user, working
  directory, hostname, restart policy, devices, privileged, added capabilities, healthcheck, labels,
  networks and dependencies.
- Everything else (`build` sections, deploy options, unknown keys) is listed as a warning above the
  preview.
- **Convert** shows the files first. **Create N files** writes them all (existing ones are marked
  "will be overwritten") and, if chosen, starts the units.

### Deleting

**Delete** in the editor, or **Delete Quadlet …** in the row menu, stops the unit, deletes the file
and reloads systemd, so the service does not come back at the next boot. The file can be restored
from the history.

To only stop it, use **Stop …**. It starts again at boot if the file has an `[Install]` section;
switch **Autostart** off to keep it off.

For a `.container` the dialog offers two more boxes, both off by default:

- **Also remove the image** (`podman rmi`): not offered when another Quadlet uses the image. If
  Podman refuses because another container uses it, the file is deleted anyway and a warning names
  the image.
- **Also delete the volumes** (`podman volume rm`): the named volumes of `Volume=` lines; a volume
  from a `.volume` file goes together with that file. Volumes another Quadlet mounts are kept.

> [!WARNING]
> Deleted volume data is gone; the history keeps only the files.

Host folders (`Volume=/srv/app:/config`) are never deleted; the dialog lists them. `.network` files
and other Quadlets the container referred to stay too.

## Your own images

A `.build` file builds an image from a Containerfile (Dockerfile). A container runs it with
`Image=<name>.build`, and systemd builds it before the container starts.

**New service › Container from a template** has both parts. *Build your own image (Containerfile)*
writes:

```ini
[Build]
ImageTag=localhost/tools:latest
SetWorkingDirectory=/srv/tools
File=Containerfile
```

*Container from your own image* writes the container with `Image=tools.build` and
`AutoUpdate=local`. Create the Containerfile with **New file** in the file explorer.

The build's page (kind *Build*) shows the image name, the Containerfile (linked to the file
explorer), the build context and the containers using the image.

**Rebuild** runs `systemctl restart tools-build.service`, shows the build output and, if ticked, then
restarts those containers. Without Quadeck, `podman auto-update` restarts containers with
`AutoUpdate=local` after a rebuild.

## Podman settings

The **Podman** page holds what all containers share, in three tabs: **Images and volumes**,
**Secrets** and **Auto-update and configuration**. The last one has:

- **`podman-auto-update.timer`**: on/off and schedule. A custom schedule is checked with
  `systemd-analyze calendar` and written as a drop-in
  `/etc/systemd/system/podman-auto-update.timer.d/50-quadeck.conf`; the vendor file stays untouched.
- **Auto-update for all containers** (Podman 5 and newer): a Quadlet drop-in
  `container.d/50-quadeck-autoupdate.conf` with `AutoUpdate=registry`, so every `.container` file
  takes part in `podman auto-update`.
- **`containers.conf`** and **`registries.conf`**: a form for common settings plus a text editor. The
  file must parse as TOML; the previous version is kept next to it as `.quadeck-bak`.
- **`storage.conf`** is read-only here: changes can make existing containers unusable.

### Secrets

Keep passwords and tokens in Podman secrets, not in the Quadlet file, which is readable, versioned
and easily copied. The **Secrets** tab:

- lists the secrets, the Quadlet files that use them (`Secret=`) and when they changed, never their
  values;
- **New secret …**: the value goes only to Podman's API in the request body, never on a command line
  or into a log;
- **Replace …** swaps the value (Podman 4.7 or newer); the container sees it after a restart;
- **Delete** works only for secrets no Quadlet file names.

In a Quadlet file, a secret is an environment variable (`Secret=name,type=env,target=VAR`) or a file
(`Secret=name` → `/run/secrets/name`). The editor's form has `Secret` too.

#### Passwords in plain text

The tab lists `Environment=` entries in `.container` files whose name ends in PASSWORD, PASSWD, PASS,
SECRET, TOKEN, API_KEY, PRIVATE_KEY or CREDENTIALS (not `*_FILE`, not `${VAR}`), by key only. The
editor warns on such lines too.

**Move to a secret …** creates the secret and rewrites only that line, so the container gets the same
variable:

```ini
# before
Environment=DB_USERNAME=immich DB_PASSWORD=…
# after
Environment=DB_USERNAME=immich
Secret=immich-db-password,type=env,target=DB_PASSWORD
```

It can restart the container, and removes the secret again if the file cannot be saved.

> [!WARNING]
> The old version with the password stays in the editor's history.

### Storage & cleanup

The **Images and volumes** tab shows what Podman keeps on disk and what uses it:

- **Overview**: size of images, volumes and containers, what could be freed, where they are stored
  (`graphRoot`) and how full that disk is. Measuring takes a moment on a large server.
- **Images**: size (without shared layers), age and **used by**: containers, or the Quadlet whose
  `Image=` names it, even while stopped. *old version of …* is what an update leaves behind.
- **Volumes**: size, created, used by, their `.volume` file and folder. Unused ones come first.
- **Stopped containers**: state, exit code, since when. Those of a Quadlet or pod are not removed
  here.
- **Delete** next to anything unused; volumes ask first, they hold data.

#### Clean up

**Clean up …** previews exactly what goes and how much it frees:

| Option | Default | Removes |
|---|---|---|
| *Safe* | on | stopped containers without a Quadlet or pod, untagged old image versions, networks without containers (never the default network or one from a `.network` file) |
| *More thorough* | off | all images no container and no Quadlet uses; pulled again when needed |
| *Volumes without a container* | off (red box) | the volumes you pick one by one |

Whatever only the removed containers used is freed with them. Right before deleting, Quadeck reads
everything again and skips what is in use by now. It deletes **without force**, so Podman refuses
anything in use; the result shows what was not freed and why. Needs unlocking; off in read-only mode.

#### Clean up regularly

**Clean up regularly** creates `quadeck-podman-prune.timer` (Sundays or monthly on the 1st, 04:00,
persistent, low priority). It runs `podman container prune` for stopped containers without a
`PODMAN_SYSTEMD_UNIT` label and `podman image prune` for untagged images, both only older than a
week. It never touches volumes, tagged images or networks. Its journal is under **Services › Scheduled**.
