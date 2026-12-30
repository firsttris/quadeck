---
description: >-
  Package and container image updates in Quadeck: AUR, reboot hints, jobs, installed packages, boot entries and reboot.
---

# Updates and packages

See what can be updated on the host and in your containers, install it with live output, and reboot safely. The **Updates**
page has three tabs: **Updates**, **Containers** and **Installed**. Quadeck detects the package manager;
`QUADECK_PACKAGE_MANAGER` forces one.

<img src="screenshot-system.png" alt="Updates page: Arch news, pacman and AUR updates, container image updates" width="900">

| Manager | Distributions | Updates | Install / remove | Notes |
|---|---|---|---|---|
| `pacman` | Arch, Manjaro, EndeavourOS | ✅ + AUR | ✅ | Arch news, `.pacnew` files |
| `apt` | Debian, Ubuntu, Raspberry Pi OS | ✅ | ✅ | `.dpkg-dist` files |
| `dnf` | Fedora, RHEL, Rocky, Alma | ✅ | ✅ | `.rpmnew` files |
| `zypper` | openSUSE Tumbleweed, Leap | ✅ | ✅ | `dup` on Tumbleweed |
| `transactional-update` | openSUSE MicroOS, Aeon, Kalpa | ✅ | ✅ | new snapshot per change (`--continue` stacks them), reboot to apply; picked when `/` is read-only |
| `apk` | Alpine | ✅ | ✅ | |
| `rpm-ostree` | Fedora CoreOS, Silverblue, IoT | ✅ | install only, no removal | staged deployment, reboot to apply |

## Updates tab

**Update all** installs the system updates as a [job](#jobs); AUR packages on Arch have their own button. The tab shows:

- **Quadeck**: running version and newest release with a link to its notes; *Update to x.y.z* installs it and restarts
  Quadeck (see [Updating](installation.md#updating)).
- **System packages**: old → new version, repository, download size. Refreshed hourly and on **Check now**. On Arch the
  check syncs a *copy* of the package database (like `checkupdates`), never a partial `pacman -Sy` that would leave the
  system half-updated.
- **Reboot recommended**: a kernel, systemd, glibc or similar is in the list, or the running kernel was already replaced
  on disk.
- **Arch news**, with entries newer than your last system update highlighted: they may need manual steps.
- **New config files** waiting for a merge (below).

### New config files

Quadeck finds `.pacnew` and `.pacsave` (Arch), `.rpmnew` and `.rpmsave` (Fedora, openSUSE), `.dpkg-dist`, `.dpkg-new`,
`.dpkg-old` and `.ucf-dist` (Debian) and `.apk-new` (Alpine). A click shows what the file is for and the difference
between yours (−) and the package's new one (+), with three ways out:

- **Keep mine …**: the new file is deleted.
- **Take over new version …**: yours is replaced (kept as `<file>.quadeck-bak`, owner and mode stay).
- **Merge …**: edit your version next to the diff and save exactly that text.

> [!WARNING]
> Some files only offer "keep", because the new one does not know your users, disks or names: `passwd`, `shadow`,
> `group`, `gshadow`, `shells`, `fstab`, `crypttab`, `sudoers`, `hosts`, `hostname`.

<details>
<summary>Other safeguards and special files</summary>

- `.pacsave` files (your version of a removed package) can only be viewed and deleted.
- Taking over as it is is refused for a `mkinitcpio.conf` whose `MODULES`/`HOOKS`/`BINARIES`/`FILES` differ from yours
  (think `sd-encrypt`) and for an `smb.conf` that holds your shares. Merge instead.
- `sshd_config` is checked with `sshd -t` and `smb.conf` with `testparm` before writing (nothing changes when they
  refuse); sshd and Samba reload afterwards.
- `locale.gen` runs `locale-gen`; a changed `mkinitcpio.conf` starts `mkinitcpio -P` as a job.

</details>

### AUR

Building needs `yay` or `paru` and a normal user, because `makepkg` refuses root: `QUADECK_AUR_USER`, else the first
member of `wheel`/`sudo`/`admin`.

> [!WARNING]
> While the job runs, that user may run `pacman` through `sudo` without a password
> (`/etc/sudoers.d/zz-quadeck-aur`, removed when the job ends and on helper start). PKGBUILDs are not shown; to read
> them first, build by hand.

### Package cache

The **Package cache** card shows the space used by downloaded packages and, on Arch with yay or paru, by AUR builds.
**Clean up …** asks which to clean and runs this as a job, which prints how much was freed:

| System | Folder | Command | What stays |
|---|---|---|---|
| Arch with `paccache` (pacman-contrib) | `CacheDir` from `pacman.conf`, else `/var/cache/pacman/pkg` | `paccache -r -k2`, then `paccache -r -u -k0` | the last two versions of every installed package, to go back with `pacman -U` |
| Arch without `paccache` | same | `pacman -Sc` | the installed versions |
| Arch, yay / paru | `~/.cache/yay` / `~/.cache/paru/clone` of the AUR user | `find … -mindepth 1 -maxdepth 1 -type d -exec rm -rf --one-file-system` **as that user** | the helper's own files (yay's `vcs.json` tracks -git packages) |
| Debian, Ubuntu | `/var/cache/apt/archives` | `apt-get clean` | nothing |
| Fedora, Rocky | `/var/cache/libdnf5` or `/var/cache/dnf` | `dnf clean packages` | nothing |
| openSUSE | `/var/cache/zypp/packages` | `zypper clean` | nothing |
| Alpine (with a local cache) | `/etc/apk/cache` | `apk cache clean` | the packages in `world` |

The AUR cache is never cleaned as root (a folder owned by root is refused). MicroOS and Fedora Atomic have no such
cache and no card.

## Containers tab

Containers with `AutoUpdate=registry` are checked with `podman auto-update --dry-run`: update available, up to date or
error. **Check now** here asks only the registries, on the **Updates** tab only the system packages.

- **Update all** runs `podman auto-update` with rollback: a container that fails its healthcheck goes back to the old
  image.
- A container's own button pulls its image and restarts its unit. If the unit does not start or fails within ten
  seconds, the previous image is restored and the job ends as failed.

## Installed tab

All installed packages with search and filters: explicitly installed, dependencies, foreign (AUR, local), orphans.
Details show dependencies and *required by*.

- **Remove …** first shows what would go: the package and every dependency nothing else needs afterwards. Several
  packages can be selected at once; **Remove all orphans …** clears the orphans.
- Packages the system needs (kernel, systemd, glibc, the package manager, sudo, OpenSSH, Podman, Quadeck's own tools)
  are protected, also in the helper.

## Podman tab

Podman has its own page (**Services → Podman**): auto-update timer, `AutoUpdate=registry` for all containers, registries,
`containers.conf`, and images, volumes and stopped containers with cleanup. See
[Units and Quadlets](quadlets.md#podman-settings).

## Boot and reboot

Restart into the new kernel and make sure the server comes back: **Hardware → Boot and restart**. The "Reboot
recommended" banner on the **Updates** page links there.

<img src="screenshot-boot.png" alt="Boot and reboot: hints, reboot, boot loader, systemd-boot entries and kernels" width="900">

- **Reboot**: asks first, names what boots and warns about a running job; the page reloads when the server is back.
  **Into the UEFI settings …** (if the firmware supports it) leaves the server waiting there for someone at the machine.
- **Entries** (systemd-boot, from `bootctl list`): kernel version, default and running one.
  - **Make default** sets the default (`bootctl set-default`).
  - **Boot this once …** boots another entry one time (`bootctl set-oneshot`), to try a kernel or fall back to linux-lts. The next reboot uses
    the default again, so a reset is enough if something goes wrong. A pending one can be withdrawn.
  - Entries systemd-boot finds itself (Windows, macOS, EFI shell) get both buttons too.
- **Warnings**: `$BOOT` too small for another kernel with its initramfs (a kernel update can then leave the system
  unbootable), entries pointing to missing files, an outdated loader on the ESP, no second kernel, no default entry.
- **Boot loader**: version, firmware, Secure Boot, free space on `$BOOT` and the menu timeout (`bootctl set-timeout`;
  the EFI variable wins over `loader.conf`). **Update boot loader** runs `bootctl update` when the ESP's binary is older
  than the installed systemd.
- **Kernel parameters of this boot** from `/proc/cmdline`, known ones explained (`i915.enable_guc`,
  `usbcore.autosuspend`, `nvme_core.default_ps_max_latency_us`, `pcie_aspm`, IOMMU, …).

With GRUB you only get the reboot and the kernel parameters.

### Editing boot entries

The row menu "⋯" of an entry (a `.conf` in `loader/entries`) has **Edit …**, **Make a copy …**, **Rename …**,
**Delete …** and **New entry …** (filled from the default). Edit as a **Form** (title, kernel, initramfs and microcode
from the boot partition, each `options` parameter explained; other lines stay as they are) or as **Text**.

> [!WARNING]
> A typo can keep the server from booting. Edit a copy, **Boot this once …**, and only when it works
> **Make default**.

- Changes are checked while you type: a kernel (`linux`, `efi` or `uki`), every named file exists on the boot partition
  (paths start with `/` there), `options` contains `root=` when this system boots with one, no unknown keys or missing
  values. Errors block saving; you see a diff first.
- The default and the running entry are never edited in place: **Edit as a copy …** opens a copy (`arch-copy.conf`).
- Deleting refuses the default, running and one-time entry and the last entry that boots.
- Renaming keeps an entry's default or one-time status. Names: letters, digits, `@ _ . + ~ -`, ending in `.conf`.
- Every version, also of deleted entries, is kept in `/var/lib/quadeck-helper/boot-history` (30 per file) and can be
  loaded and saved again.

### Second kernel (Arch)

`linux`, `linux-lts`, `linux-zen` and `linux-hardened` can be installed side by side. An older version of the same
kernel cannot be installed beside the newer one, so a second flavour is your way back.

1. **Install** (with `-headers` when DKMS modules such as NVIDIA or ZFS are installed).
2. **Create boot entry …**: classic systemd-boot `.conf` entries don't appear by themselves. It copies the default
   entry (same `options`, microcode kept) with kernel and initramfs swapped, shows the file first and writes e.g.
   `loader/entries/arch-lts.conf`.
3. **Boot this once …** or **Make default**.

**Remove …** refuses the running kernel, the default entry's and the last one. The leftover entry is marked as missing
files; delete it from its row menu. Fedora and Debian kernels come with their own entries.

## Jobs

Everything that changes packages or files runs as a job with live output, one at a time.

- Close the dialog and reopen it from the job chip in the top bar; the last 20 jobs stay available.
- A job survives restarts of Quadeck, Podman and the helper: it is a systemd unit `quadeck-job-<id>.service`
  (`journalctl -u 'quadeck-job-*'`). Without `systemd-run` (or with `QUADECK_JOB_LAUNCHER=spawn`) it runs as a child of
  the helper.
- Package managers run non-interactively (`--noconfirm`, `-y`); questions get the default answer.
- Starting a job needs the [unlock](security.md#unlock). Jobs run as root, except the AUR build.

### When a job fails

`--noconfirm` answers "no" where a question has no safe default, so the package manager stops. The dialog then marks the
lines that matter, explains them and offers the next step (**Copy error lines** copies them):

| Recognised | Next step offered |
|---|---|
| two packages in conflict (pacman) | **In the terminal: pacman -Syu** to confirm the swap yourself, Arch news |
| a file already exists (pacman), with or without an owning package | terminal |
| package signature unknown or untrusted | **update the keyring, then the system** (`pacman -Sy archlinux-keyring`, then `pacman -Su`) |
| database locked by an interrupted run (`db.lck`) | **remove the lock and try again**; refused while pacman, yay, paru or makepkg runs |
| download failed (mirror down, file gone) | **try again** |
| not enough space | the [package cache](#package-cache), **Disks**, terminal |
| an AUR package did not build (yay, paru, makepkg) | the package's AUR page, terminal |
| a missing key for an AUR package's sources | the key to import with `gpg --recv-keys` as the AUR user |
| apt: lock held by another process, dpkg interrupted | try again; **In the terminal: dpkg --configure -a** |
| anything else | the last error lines marked, terminal |

If pacman stopped before its transaction, the hint says that nothing was changed. "In the terminal" opens a
[terminal](terminal.md) session and types the command (with `sudo` if the shell is not root) without running it: you
press Enter. Only commands from a fixed list can be typed this way.

## Installing missing tools

The disks, shares and SSH pages show an **Install** button when smartmontools, Samba, the NFS server or OpenSSH is
missing, with the console command (`sudo pacman -S --needed samba`, `sudo apt install samba`, …). The button installs as
a job and enables the service where needed.
