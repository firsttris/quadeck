---
title: Übersicht
description: >-
  Alle Seiten der Doku von Quadeck auf einen Blick und wie Quadeck auf deinem Server arbeitet.
---

# Die Doku von Quadeck { #quadeck-documentation }

Verwalte deinen Podman-Heimserver im Browser. Beginne mit der [Installation](../installation.md) oder such dir aus, was
du brauchst. Die verlinkten Seiten sind auf Englisch.

| | |
|---|---|
| [Installation](../installation.md) | Voraussetzungen, Installationsskript, Einstellungen, Aktualisieren, Deinstallieren |
| [Startseite und Apps](../dashboard.md) | Desktop und Dock, App-Symbole, Widgets, Farbschemata, Befehlspalette |
| [Plugins](../plugins.md) | eigene Widgets auf der Startseite |
| [Units und Quadlets](../quadlets.md) | Dienste, Journal, Quadlet-Editor, Compose-Import, Podman |
| [systemd-Editor und Timer](../systemd.md) | Units bearbeiten, Aufgaben planen, Cron importieren |
| [Updates und Pakete](../updates.md) | Pakete, AUR, Container-Images, Start und Neustart |
| [Festplatten und Dateien](../disks.md) | SMART, Standby, Speicherplatz, fstab, Dateimanager |
| [Backups](../backups.md) | Backups mit restic und Wiederherstellen, auch für deine anderen Rechner |
| [Freigaben](../shares.md) | SMB-Freigaben und NFS-Exporte |
| [Hardware](../hardware.md) | CPU, Arbeitsspeicher, GPUs, Sensoren, Verbindungen, Strom |
| [Benutzer](../users.md) | Konten, Gruppen, Passwörter, Schlüssel |
| [SSH](../ssh.md) | Schlüssel, Härtung, Anmeldungen |
| [Terminal](../terminal.md) | eine Shell auf dem Server und in Containern, anfangs aus |
| [Netzwerk](../network.md) | Schnittstellen, Geräte, Ports, Firewall, Reverse Proxy, Speedtest |
| [Benachrichtigungen](../notifications.md) | E-Mail, ntfy, Telegram und mehr, wenn etwas ausfällt |
| [Sicherheit](../security.md) | Entsperren, Anmeldung, Härtung, was wo gespeichert wird |
| [Entwicklung](../development.md) | Einrichten mit Demodaten, Architektur, Tests, Releases |

## So arbeitet Quadeck { #how-quadeck-works-in-one-minute }

- **Zwei Prozesse.** Die Web-App läuft ohne Root. Ein kleiner Root-Helfer mit einer festen Liste von Aktionen macht
  jede Änderung am Server ([Sicherheit](../security.md)).
- **Lesen ist frei, Ändern braucht Entsperren.** Das Passwort eines Linux-Administrators (root, `wheel`, `sudo` oder `admin`)
  entsperrt für 15 Minuten.
- **systemd hat das letzte Wort.** Container aus Quadlet-Units werden über systemd gesteuert.
- **Keine Konfiguration nötig.** Apps, ihre Adressen und Symbole kommen aus Caddy, Podman und den Quadlet-Dateien.
- **Deine Konfigurationsdateien bleiben sicher.** Was Quadeck bearbeitet, wird vorher geprüft und behält eine Sicherung
  oder einen Verlauf.
