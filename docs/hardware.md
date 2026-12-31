---
description: >-
  The Quadeck hardware page: CPU, memory, GPUs, USB, sensors, PCIe and SATA links, warnings and power.
---

# Hardware

A read-only spec sheet of your machine, plus what it draws in power. Open **Hardware** in the *Settings* app, click the
host name in the top bar, or use Ctrl+K → Hardware. The page has the overview, **Power** ([below](#power)) and **Boot and
restart** ([boot entries, kernel parameters, restart](updates.md#boot-and-reboot)).

## On one screen

- **At a glance**: CPU, memory, GPUs, mainboard and BIOS.
- **Processor**: model, cores and threads, maximum clock, L3 cache, hardware virtualisation (VT-x/AMD-V).
- **Memory**: the slots, filled (size, type, speed, module) or free, maximum supported and ECC, to plan an upgrade.
  Slots need `dmidecode`; without it you only see the total.
- **Mainboard and BIOS**: vendor, model, form factor, BIOS version and date.
- **Graphics**: each GPU with driver and device nodes, and the Quadlet line to copy
  (`AddDevice=/dev/dri/renderD128`) that gives Jellyfin or Immich hardware transcoding.
- **Sensors**: temperatures, fan speeds, voltages and power, grouped by chip.
- **USB devices**: name, maker, USB version, driver. Zigbee and Z-Wave sticks get the path `/dev/serial/by-id/…` to
  copy: use it in Home Assistant, Zigbee2MQTT or `AddDevice=`, because unlike `ttyUSB0` it survives reboots.
- **SATA links**: speed per disk. 3 Gbit/s on a 6 Gbit/s disk and port usually means a cable or port problem, like rising
  CRC errors on the [disks page](disks.md).
- **PCIe devices**: grouped by kind, with kernel name (`nvme0`, `enp5s0`), driver and link (`x4 · PCIe 4.0`).

## Warnings

- An NVMe drive, storage controller or network card with fewer lanes than it supports, or an NVMe drive on an older PCIe
  generation: usually the slot (see the mainboard manual). GPUs are left out, they slow their link when idle.
- A SATA link slower than disk and port allow.
- A temperature within 5 °C of critical.
- A BIOS four years old or more (hint).
- A virtual machine (note): you see virtual hardware.

## Where the data comes from

From the kernel (sysfs, procfs, `lscpu`), so `lspci` and `lsusb` are not needed. Full device names need the `hwdata`
package.

Missing sensors? The kernel module for your board's sensor chip is probably not loaded (`nct6775`, `it87`).

## Power

**Hardware → Power** shows current draw per component and use over time. Without a meter at the socket the total is
always *estimated*; each part says whether it is measured.

| Part | How |
|---|---|
| **CPU** | measured (RAPL, `/sys/class/powercap/intel-rapl:*`, Intel and AMD; includes DRAM where reported); without counters (VMs, ARM) estimated from load, 4 W idle to about 34 W |
| **GPU** | as the driver reports it (`nvidia-smi power.draw`, amdgpu/i915); integrated graphics without a reading count 0 W, an AMD APU's may include some CPU |
| **Disks** | estimated: spinning 6 W (standby 0.8 W), SATA SSD 1.2 W, NVMe 3 W. Standby is read with `hdparm -C` without waking the disk; USB disks are not asked (some bridges wake them) and count as spinning |
| **Rest** | estimated: mainboard, RAM, fans, network (15 W by default) plus power supply loss (10 % by default) |

Below that:

- **Today**, **this month** (with projection) and **per year** in kWh and euros.
- **Usage** by component: 24 hours, 7 or 30 days, or 12 months, with the peak.
- **Disks in detail**: watts, standby hours today and what standby saves a month, linked to
  [disk energy saving](disks.md).

**Settings …** takes the electricity price (€/kWh), base value (W) and supply loss (%). Measured the server at the socket?
Adjust the base value until *Now* matches.

The overview gets a **Power** card (watts, kWh per day, € per month) with a 7-day chart after the first reading. History
is kept for two years; time when the server or Quadeck was off is not counted.
