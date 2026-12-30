---
description: >-
  Disks in Quadeck: SMART verdicts, self-tests, standby, disk usage, an fstab editor with checks and a two-pane file explorer.
---

# Disks and files

See how healthy your drives are, find what fills them, mount new ones and move files around. The **Disks** page has three
tabs: **SMART** (health), **Space** (which folders use it) and **Mounts** (`/etc/fstab`). **Files** in the dock is a file
explorer for your data.

<img src="screenshot-disks.png" alt="Disks page: SMART verdict, temperature, hours and sector counters per disk, with advice" width="900">

## SMART

Quadeck reads every drive with `smartctl` (from smartmontools) every 30 minutes, on **Read now**, and when you open the page
with an older reading. Sleeping disks are not woken; their last values stay until they spin up.

### Per disk

Model, serial, capacity, type (HDD, SSD, NVMe), temperature, power-on hours, SSD wear, reallocated and pending sectors,
uncorrectable and CRC errors, the last self-test and a verdict.

### Usage

Each card shows what is mounted from the disk: partition → mount point → file system, and how full it is.

- The bar turns yellow at 85 %, red at 90 % or when it will be full within two weeks.
- The trend ("+1.8 TB a month · full in about 4 weeks") uses the last 30 days and appears after two days of history.
  Below about 0.6 % a month a disk counts as "steady"; forecasts beyond ten years are not shown.
- A file system on RAID or LVM shows on each of its disks ("shared with sdb").

A disk without a mounted partition links to **Mounts**; **What uses the space?** opens [Space](#space). Reading the fill
level never wakes a disk. Fragmentation is not shown: it hardly matters on ext4, XFS and SSDs, and measuring it would read
the whole disk.

### Temperature sensor

SATA disks report their temperature to the kernel only with the `drivetemp` module. Without it the start page shows the
SMART value, up to 30 minutes old. The page tells you when that is the case; to load the module now and at every boot:

```sh
sudo modprobe drivetemp
echo drivetemp | sudo tee /etc/modules-load.d/drivetemp.conf
```

If it is loaded and there is still no sensor, the disk doesn't report one (USB enclosures, RAID controllers).

### The verdict

The assessment is the one from [snapraid-ui](https://github.com/firsttris/snapraid-ui):

| Level | When |
|---|---|
| **critical** | the drive reports itself as failing (`FAIL`), a pre-failure attribute is below its threshold now (`PREFAIL`), wear at 100 %, temperature at 60 °C or more |
| **Warning** | a pre-failure attribute was below its threshold in the past, entries in the drive's error log, reallocated, pending or uncorrectable sectors (attributes 5, 197, 198), reported uncorrectable read errors (187), CRC errors (199) that grew during the last 7 days, media errors on NVMe, wear at 80 % or more, temperature above 50 °C, a failed or aborted last self-test, SMART data not readable |
| **healthy** | nothing of the above |

Every finding says what to do:

- **replace the disk**: failing status, sectors, read errors, wear, failed test;
- **check the cable**: CRC errors or a filling error log, usually a cable, port or power loss, not the disk;
- **cool it**: temperature;
- **check access**: SMART not readable.

Virtual drives and USB bridges without SMART are shown neutrally.

<details><summary>Why an old CRC error count is no problem</summary>

CRC errors (attribute 199, `UDMA_CRC_Error_Count`) are transfers between controller and disk that arrived damaged and were
sent again; no data is lost. The counter never goes back to zero, not even after a new cable or formatting. So only growth
in the last 7 days is a warning ("5 new CRC errors since …, 14 in total"); an old count is a grey note. If it stays put
after swapping a cable, the problem is solved.

</details>

### History

Temperature, sector and error counters and wear are sampled hourly and kept for a year (daily maximums above 30 days). Open
it per disk for 30, 90 or 365 days. A *rising* counter is the warning sign, not one old reallocated sector.

### Self-tests

**Short test** (a few minutes) and **Long test** (hours, the whole surface) need the [unlock](security.md#unlock). The disk
shows progress and the test log.

### Energy saving (standby)

Each hard disk has a **Standby** line: awake or asleep (checking does not wake it), Quadeck's setting, and spin-ups per day
over the last week. SSDs and NVMe disks manage their power themselves. Without `hdparm` the page offers to install it.

**Energy saving …** opens the settings of a disk:

- **Standby after**: never, 10, 20 or 30 minutes, 1 or 2 hours. 20–30 minutes suits data and media disks. Shorter means more
  spin-ups, which wear motor and heads; above 24 a day Quadeck warns and suggests a longer time.
- **The disk's own power management (APM)**:
  - *Let the disk decide* (default): nothing is set;
  - *Save power (127)*: the disk may park its heads and spin down by itself;
  - *Performance (254)*: it never spins down by itself, against constant head parking.
- **What keeps it awake?** lists programs (with their systemd unit) that have files open on the disk now. Short wake-ups
  (media scans, logs, indexers) may not show.

No standby for the system disk (`/`, `/boot`, `/var`, `/usr`, `/home`), md RAID members and disks without a serial number.
USB enclosures often ignore the command; the dialog then points to `hd-idle`.

Saving needs the unlock and applies at once, and again after a reboot or replugging. **Remove setting** switches the disk's
standby timer off. A disk cannot report its standby time, so Quadeck shows its own rule and lists other places that set
standby (own udev rules with `hdparm -S`, `spindown_time` in `/etc/hdparm.conf`, `hd-idle`) without changing them.

<details><summary>What gets written</summary>

One line per disk in `/etc/udev/rules.d/69-quadeck-power.rules`, matched by serial number (never `/dev/sdX`), with a history
in `/var/lib/quadeck-helper/power-history`. Removing the setting also runs `hdparm -S 0`.

</details>

### On the overview

The storage card shows a SMART dot per disk, and **Disks** in the dock counts disks with a finding. SMART problems also go
out as [notifications](notifications.md).

### Without smartmontools

The page offers to install it, with the command for your distribution. Usage on the storage card and the file explorer work
without it.

## Space

**Space** draws the folders of a disk as rings, like Filelight: the wider a segment, the more it uses. Click a segment to
open the folder, the middle to go up. A list by size beside it works with keyboard and phone. In data areas a button opens
the folder in the [file explorer](#file-explorer).

- **Scan** runs only when you start it, with `du` at idle priority. On big hard disks it takes minutes and wakes a sleeping
  disk. It goes on if you leave the page, and you can cancel it.
- The result is kept until the next scan (in `/var/lib/quadeck-helper/space`, root only); the page shows its age.
- File systems outside the data areas, such as the system disk, need the [unlock](security.md#unlock).

<details><summary>What is counted, and why the sum can differ from the fill level</summary>

A scan stays on its file system: other disks mounted inside are left out; folders mounted twice and hard links count once.
On btrfs, subvolumes are included, snapper and Timeshift snapshots are not.

Above 2 % difference the page says so: metadata, snapshots and deleted but still open files use space without a folder;
compressed or reflinked data counts in full in every folder.

</details>

## Mounts (fstab)

See what `/etc/fstab` mounts where, and add, change or remove data disks. A broken fstab can stop the server in emergency
mode at boot, so every change is [checked](#the-checks) first.

### The list

- **Configured**: each entry with mount point, file system, usage, device, whether it is mounted and whether it would
  **stop the boot** if the disk is missing (no `nofail`). Shares, NFS exports and Quadlet volumes below the mount point are
  named.
- **System entries** (`/`, `/boot`, `/boot/efi`, `/home`, swap, pseudo file systems, root subvolumes): view only.
- **Not configured**: other file systems (without RAID members, LUKS containers and swap), with **Add to fstab …**.

### Adding and changing

The dialog shows the resulting fstab line as you type and proposes:

- mount point `/mnt/<label>`;
- the device by **UUID**, stable when `sdb` becomes `sdc` (label or PARTUUID also possible);
- `nofail` with a 10-second wait (`x-systemd.device-timeout=10s`) and `noatime`;
- btrfs: `compress=zstd`; NTFS, exFAT, FAT: `uid`, `gid`, `umask` (they have no Linux permissions);
- check at boot (fsck): 2 for ext4, 0 for file systems not checked at boot.

Switches cover automount on first access, read-only and `nodev,nosuid`; other options go into the free field.

### The checks

While you type and again before writing:

1. **Form**: absolute mount point outside system directories (`/etc`, `/usr`, `/var`, `/home`, `/boot` …), options that make
   sense (unknown ones are only a hint; the test mount decides).
2. **Whole file**: no mount point twice; protected lines stay unchanged.
3. **Host**: the device exists and has that file system, the driver or mount helper is installed (else the package is named),
   the mount point is free, and whether the directory is empty.
4. `findmnt --verify` on a copy of the new file.
5. **Boot**: if systemd would now stop the boot when the disk fails, you must confirm that explicitly.
6. **Test mount** with exactly these options in a temporary directory, before `/etc/fstab` is touched.

### Writing

You confirm a diff and the steps. Then Quadeck creates the mount point if needed, writes the file (the previous one stays as
`/etc/fstab.quadeck-bak` and in `/var/lib/quadeck-helper/fstab-history`), reloads systemd and mounts or remounts.

If a step after writing fails, the previous file is restored. Removing an entry unmounts it first and refuses if it is busy.
**History** shows earlier versions with a diff and restores one through the same checks.

### If the server does not boot anyway

In emergency mode, log in as root and restore the previous file:

```sh
cp /etc/fstab.quadeck-bak /etc/fstab
systemctl daemon-reload
reboot
```

## File explorer

**Files** in the dock (`/files`) is for moving a download into the media folder or cleaning up, not for administering the
system.

### Areas

`/mnt`, `/srv`, `/media`, `/home`, `/data` and mounted data file systems elsewhere, each with its free space.
`QUADECK_FILE_ROOTS` replaces the list (comma-separated). System directories (`/etc`, `/root`, `/boot`, `/usr`, `/var`,
`/proc`, `/sys`, `/dev`, `/run` …) are never reachable, and symlinks cannot lead out of an area.

### Working with files

- Browse with the path bar, show hidden files, sort by name, date or size.
- **New folder**, **New file** (both get the parent folder's owner), **Rename**, **Copy / Cut / Paste**, **Delete**.
- Keys: Ctrl+C/X/V, F7, Shift+F7, Del, F2.

Deleting a folder never reaches into a file system mounted inside it.

Every change needs the [unlock](security.md#unlock). Overwriting asks first; copying a folder into itself or deleting an area
is refused. **There is no trash: deleted is deleted.**

Copy, move, delete, unpack and pack run as [jobs](updates.md#jobs) with live output, so large folders block nothing and
survive a restart of Quadeck.

### Two panes

**Two panes** puts two folders side by side, like Total or Double Commander. The pane you click or focus is the **source**
(framed), the other the **target**; **Copy →** and **Move →** follow that direction.

| Key | Does |
|---|---|
| F5 / F6 | copy / move the selection to the other pane (F5 does not reload the page here) |
| F7 | new folder |
| Shift+F7 | new file |
| Del / F8 | delete |
| F2 | rename |
| drag a row onto the other pane | copy; hold Shift to move |

With one pane, **Copy to …** / **Move to …** in a row's **⋯** menu (or F5/F6) opens the second one. Both folders are in the
address (`/files?path=…&right=…`), so you can bookmark them. On a phone the panes are tabs, **Left** and **Right**.

### Archives

**Unpack …** in the **⋯** menu (`.zip`, `.tar`, `.tar.gz`/`.tgz`, `.tar.bz2`, `.tar.xz`, `.tar.zst`) first shows file count,
unpacked size and free space. It unpacks into a new folder named after the archive, or **Here**, or **Into the other pane**.
Existing files are kept unless you tick **Overwrite existing files**.

**Pack …** in the toolbar packs the selection as `.zip` or `.tar.gz` next to it, handy to download a folder. `.zip` needs
`zip`/`unzip`; the dialog offers to install them.

Both run as the **owner of the target folder**, not as root. `unzip` needs that owner to be able to read the archive.
Owners and permissions stored in the archive are not taken over.

<details><summary>What makes Quadeck refuse an archive</summary>

Every entry is checked before anything is written (and again in the job); one dangerous entry refuses the whole archive:

| Refused | Why |
|---|---|
| absolute paths, paths with `../` | they would write outside the target ("zip slip") |
| symlinks pointing outside the archive (also in zips) | later entries could write through them |
| setuid/setgid bits, device files, FIFOs | they don't belong in a data area |
| a symlink in the target where the archive writes | unpacking would follow it |
| more data than free space | a full disk (or a zip bomb) |

Owners and permission bits from the archive are not taken over.

</details>

### Opening files

A click does what fits the file; the **⋯** menu offers **Open in the editor**, **Open in a new tab** and **Download** where
they apply.

| File | A click |
|---|---|
| text | opens the editor |
| photos, PDFs, audio and video the browser can play (MP4, WebM, MP3, FLAC …) | opens a new tab |
| everything else (archives, ISOs, MKV …) | downloads |

Videos start at once and can jump to any point. Whether one plays is up to the browser: MP4 with H.264 and WebM everywhere,
MKV often only in Chrome, HEVC rarely. Quadeck converts nothing; use Jellyfin for that. Files cannot run scripts on
Quadeck's address; HTML and SVG open as text.

### Text files

The editor opens scripts, notes and configuration (`.sh`, `.patch`, `.txt`, `.md`, `.yml`, `.conf`, `.env`, `Dockerfile` …);
a file with an unknown ending if its start looks like UTF-8 text. Files over 2 MB are not opened.

Reading is free; **Next** shows the diff, **Save** needs the unlock. Owner, mode and Windows line endings (CRLF) are kept,
and the file is never half written. If it changed since you opened it, saving is refused.

> [!NOTE]
> Keys and credentials are only shown or downloaded after unlocking: everything in `.ssh`, `.gnupg`, `.docker`, `.aws`,
> `.kube` and similar folders, `.env` files, `id_*` keys, `*.key`, `*.pem`, `.netrc`, `.pgpass` and the like.
